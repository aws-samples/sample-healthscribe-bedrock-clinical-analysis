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
