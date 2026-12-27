import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { AsclepiusStack } from '../lib/asclepius-stack';

// Synthesizes the stack once and checks that strangers cannot get access to patient data.
const app = new cdk.App();
const stack = new AsclepiusStack(app, 'TestStack', {
  env: { account: '123456789012', region: 'us-east-1' },
  stage: 'test',
});
const template = Template.fromStack(stack);

test('Cognito user pool allows admin-created users only', () => {
  template.hasResourceProperties('AWS::Cognito::UserPool', {
    AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
  });
});

test('User pool client allows SRP sign-in only, not USER_PASSWORD_AUTH', () => {
  template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
    ExplicitAuthFlows: Match.arrayWith(['ALLOW_USER_SRP_AUTH']),
  });
  const clients = template.findResources('AWS::Cognito::UserPoolClient');
  for (const c of Object.values(clients) as any[]) {
    expect(c.Properties.ExplicitAuthFlows).not.toContain('ALLOW_USER_PASSWORD_AUTH');
  }
});

test('Identity pool has no unauthenticated (guest) identities or role', () => {
  template.hasResourceProperties('AWS::Cognito::IdentityPool', {
    AllowUnauthenticatedIdentities: false,
  });
  template.hasResourceProperties('AWS::Cognito::IdentityPoolRoleAttachment', {
    Roles: Match.objectEquals({ authenticated: Match.anyValue() }),
  });
});

test('Cognito authenticated role has no DynamoDB delete, batch write or wildcard actions', () => {
  const policies = template.findResources('AWS::IAM::Policy', {
    Properties: {
      Roles: Match.arrayWith([{ Ref: Match.stringLikeRegexp('CognitoAuthenticatedRole') }]),
    },
  });
  const actions = Object.values(policies).flatMap((p: any) =>
    p.Properties.PolicyDocument.Statement.flatMap((s: any) => [].concat(s.Action)),
  );
  expect(actions.length).toBeGreaterThan(0);
  for (const action of actions) {
    expect(action).not.toMatch(/\*|DeleteItem|BatchWriteItem/);
  }
});

// Every IAM statement the stack writes, with the logical ID of the policy or role it sits in.
function allStatements(): Array<{ owner: string; statement: any }> {
  const out: Array<{ owner: string; statement: any }> = [];
  for (const [id, policy] of Object.entries(template.findResources('AWS::IAM::Policy')) as any[]) {
    for (const s of policy.Properties.PolicyDocument.Statement) out.push({ owner: id, statement: s });
  }
  for (const [id, role] of Object.entries(template.findResources('AWS::IAM::Role')) as any[]) {
    for (const inline of role.Properties.Policies ?? []) {
      for (const s of inline.PolicyDocument.Statement) out.push({ owner: id, statement: s });
    }
  }
  return out;
}

function roleLogicalId(prefix: string): string {
  const ids = Object.keys(template.findResources('AWS::IAM::Role')).filter((id) => id.startsWith(prefix));
  expect(ids).toHaveLength(1);
  return ids[0];
}

function policiesOfRole(prefix: string): any[] {
  const roleId = roleLogicalId(prefix);
  return Object.values(template.findResources('AWS::IAM::Policy')).filter((p: any) =>
    p.Properties.Roles.some((r: any) => r.Ref === roleId),
  );
}

test('ECS task role has no managed FullAccess policies and only the actions server.mjs uses', () => {
  const role = template.findResources('AWS::IAM::Role')[roleLogicalId('AsclepiusTaskRole')];
  expect(JSON.stringify(role.Properties.ManagedPolicyArns ?? [])).not.toMatch(/FullAccess/);
  expect(JSON.stringify(role.Properties.AssumeRolePolicyDocument)).not.toMatch(/transcribe/);
  const actions = policiesOfRole('AsclepiusTaskRole').flatMap((p: any) =>
    p.Properties.PolicyDocument.Statement.flatMap((s: any) => [].concat(s.Action)),
  );
  expect(actions.sort()).toEqual(['iam:PassRole', 's3:PutObject', 'transcribe:StartMedicalScribeStream']);
});

test('No managed policy with FullAccess is attached to any role', () => {
  for (const role of Object.values(template.findResources('AWS::IAM::Role')) as any[]) {
    expect(JSON.stringify(role.Properties.ManagedPolicyArns ?? [])).not.toMatch(/FullAccess/);
  }
});

// CDK's own bucket-notification handler needs s3:PutBucketNotification on "*"; it is not one of
// this sample's roles and is created by aws-s3-notifications.
const CDK_MANAGED_OWNERS = /^BucketNotificationsHandler/;

test('No S3, Bedrock or Lambda permission is granted on a "*" resource', () => {
  const offenders = allStatements().filter(({ owner, statement }) => {
    if (CDK_MANAGED_OWNERS.test(owner)) return false;
    const actions: string[] = [].concat(statement.Action);
    const resources: any[] = [].concat(statement.Resource);
    const scoped = actions.some((a) => /^(s3|bedrock|lambda):/.test(a));
    const wildcard = resources.some((r) => r === '*' || r === 'arn:aws:s3:::*');
    return scoped && wildcard;
  });
  expect(offenders).toEqual([]);
});

test('The only "*" resources are on actions that have no resource type', () => {
  const allowedOnStar = new Set(['transcribe:StartMedicalScribeStream', 'route53:ListHostedZones', 's3:PutBucketNotification', 'ecr:GetAuthorizationToken']);
  const offenders = allStatements().filter(({ owner, statement }) => {
    const resources: any[] = [].concat(statement.Resource);
    if (!resources.includes('*')) return false;
    return [].concat(statement.Action).some((a: string) => !allowedOnStar.has(a) && !CDK_MANAGED_OWNERS.test(owner));
  });
  expect(offenders).toEqual([]);
});

test('HealthScribe resource-access role is assumable only by HealthScribe streaming from this account', () => {
  template.hasResourceProperties('AWS::IAM::Role', {
    AssumeRolePolicyDocument: {
      Statement: [
        Match.objectLike({
          Principal: { Service: 'transcribe.streaming.amazonaws.com' },
          Condition: { StringEquals: { 'aws:SourceAccount': '123456789012' } },
        }),
      ],
    },
  });
});

test('Backend container gets the Cognito pool, client and allowed origins', () => {
  const taskDefs = Object.values(template.findResources('AWS::ECS::TaskDefinition')) as any[];
  const env = taskDefs[0].Properties.ContainerDefinitions[0].Environment.map((e: any) => e.Name);
  expect(env).toEqual(expect.arrayContaining(['COGNITO_USER_POOL_ID', 'COGNITO_CLIENT_ID', 'ALLOWED_ORIGINS', 'HEALTHSCRIBE_ROLE_ARN']));
});
