# Healthscribe Bedrock Clinical Analysis Application

A real-time audio transcription and clinical note generator featuring AI-powered multi-domain medical analysis and comprehensive care plan generation.

## 🏥 System Overview

This solution combines cutting-edge AI technologies to provide:
- **Real-time Audio Transcription** with AWS HealthScribe
- **12 AI Domain Specialists** for comprehensive medical analysis
- **Intelligent Care Plan Generation** with ICD-10 verification
- **Healthcare Data Processing** sample (not HIPAA-ready as deployed; see [Security Considerations](#-security-considerations))
- **Modern React Frontend** hosted on Amazon S3/CloudFront with Amazon Cognito authentication

## Architecture Diagram
![horizontaldiagram](architecture_diagram.png "Asclepius Architecture Diagram")

## 🏗️ Architecture

### Frontend ( Amazon S3 + Amazon CloudFront)
- **React + Vite**: Modern web application
- **Amazon S3 + Amazon CloudFront**: Static hosting with global CDN
- **Amazon Cognito Authentication**: Managed by AWS CDK
- **Real-time WebSocket**: Audio streaming interface
- **CloudScape Design**: Professional healthcare UI

### Backend Infrastructure (CDK)
- **Amazon Cognito User Pool**: Authentication and user management
- **AWS Lambda Functions**: Specialist AI agents
- **AWS Step Functions**: Multi-agent workflow orchestration
- **Amazon DynamoDB**: Visit data storage with enhanced security features
- **Amazon ECS Fargate**: WebSocket streaming service
- **Application Load Balancer**: HTTPS/WSS endpoint
- **Amazon S3 + Amazon CloudFront**: Frontend hosting

### Unified Architecture Approach

This solution uses a **unified CDK architecture**:

1. **All infrastructure managed by AWS CDK**: Provides core healthcare functionality (WebSocket, HealthScribe, data processing) as well as authentication (Cognito)
2. **S3/CloudFront hosting**: for easy deployment and cost
3. **Automated deployment**: with a single command

## 🚀 Deployment Guide

### Prerequisites

After cloning this project to your repository, run the following in local terminal:

1. **AWS CLI and CDK**
   ```bash
   npm install -g aws-cdk
   aws configure
   ```

2. **Container Runtime (Required for Amazon ECS deployment)**
   
   **Option A: Finch (Recommended - AWS's open-source container tool)**
   ```bash
   # Install Finch
   brew install finch
   
   # Initialize Finch
   finch vm init
   
   # Verify installation
   finch version
   ```
   
   **Option B: Docker Desktop**
   ```bash
   # Download from https://www.docker.com/products/docker-desktop/
   # Or install via Homebrew
   brew install --cask docker
   ```

3. **SSL Certificate (Required for HealthScribe streaming)**
   ```bash
   # Request certificate from ACM
   aws acm request-certificate --domain-name yourdomain.com --validation-method DNS
   
   # Get certificate ARN
   aws acm list-certificates
   ```


### Step 1: Deploy Backend Infrastructure

```bash
# Navigate to infrastructure directory
cd infrastructure

# Set CDK to use Finch (if using Finch)
export CDK_DOCKER=finch

# For dev deployment with custom domain
./deploy.sh dev \
    --certificate-arn arn:aws:acm:us-east-1:123456789:certificate/your-cert-id \
    --domain-name api.yourdomain.com
```

### Step 2: Deploy Frontend

```bash
# Navigate back to project root directory
cd .. 

# Install frontend dependencies
npm install

# For dev deployment
./scripts/deploy-frontend.sh dev
```

### What Gets Deployed
- ✅ **Cognito User Pool** for authentication  
- ✅ **All AWS Lambda functions** and Step Functions
- ✅ **Amazon DynamoDB tables** for data storage
- ✅ **Amazon ECS service** for WebSocket streaming
- ✅ **S3 bucket + CloudFront** for frontend hosting
- ✅ **Environment variables** automatically configured

**Access your app**: Use the CloudFront URL from the deployment output

Your application should now be up and running!

### Step 3: Add Users

Self sign-up is turned off: only an administrator can create users. Every user you add can read and edit all patient, visit and transcript records in the deployment, so add only people who should see that data. Create a user with the AWS CLI (Cognito emails them a temporary password):

```bash
USER_POOL_ID=$(aws cloudformation describe-stacks --stack-name Asclepius-dev --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue" --output text)
aws cognito-idp admin-create-user --user-pool-id "$USER_POOL_ID" --username user@example.com --user-attributes Name=email,Value=user@example.com Name=email_verified,Value=true
```

You can also add users in the Amazon Cognito console under **User management > Users > Create user**.

> **If you deployed an earlier version of this sample:** versions before this fix turned on Cognito self sign-up and gave every signed-in user read/write access to all DynamoDB tables, so anyone who signed up could read and change all records. Redeploy with the current code (Steps 1 and 2 above), or delete the stack (see [Cleanup](#-cleanup)). For an immediate stop until you can redeploy, turn off self sign-up: `aws cognito-idp update-user-pool --user-pool-id "$USER_POOL_ID" --admin-create-user-config AllowAdminCreateUserOnly=true` (this call resets user pool settings you don't pass, so redeploying is the better fix). Then review the users in the pool and remove any you don't recognize.

## 📊 System Components

### AI Specialists
1. **Diabetes Specialist**: Blood sugar and insulin management
2. **Allergy Specialist**: Allergen identification and management
3. **Kidney Specialist**: Renal function assessment
4. **Insurance Specialist**: Coverage and billing optimization
5. **Nutritionist**: Dietary recommendations
6. **Ophthalmologist**: Eye health assessment
7. **Podiatrist**: Foot and ankle care
8. **Hospital Care Team**: Inpatient coordination
9. **ADA Compliance**: Accessibility recommendations
10. **Social Determinants**: Social health factors
11. **Physical Therapist**: Mobility and rehabilitation
12. **Pharmacist**: Medication management

### Core Pipeline
- **Audio Transcription**: Real-time speech-to-text with HealthScribe
- **Summary Processing**: Medical summary generation
- **ICD-10 Verification**: Diagnostic code validation
- **Care Plan Generation**: Comprehensive treatment planning
- **Orchestrator**: Multi-agent coordination and decision making

## 🔍 Monitoring and Troubleshooting

### Check Deployment Status
```bash
# View CDK stack status
aws cloudformation describe-stacks --stack-name Asclepius-dev

# Check ECS service health
aws ecs describe-services --cluster asclepius-cluster-dev --services asclepius-service-dev

# View Lambda function logs
aws logs describe-log-groups --log-group-name-prefix /aws/lambda/asclepius
```

### Common Issues

1. **Certificate Validation**: Ensure ACM certificate is validated and issued
2. **WebSocket Connection**: Verify ALB security groups allow port 443
3. **Lambda Timeouts**: Check Amazon CloudWatch logs for function execution times
4. **AWS Step Functions Errors**: Monitor Step Functions execution history

## 🧹 Cleanup

```bash
# Destroy CDK infrastructure (buckets auto-empty in dev)
cd infrastructure
npx cdk destroy Asclepius-dev --force
```

## 📞 Support

For deployment issues:
1. Check AWS CloudFormation console for stack events
2. Review Amazon ECS service and task health
3. Monitor AWS Lambda function logs in CloudWatch
4. Verify AWS Step Functions execution history

## 🔒 Security Considerations

This is sample code for demonstration and learning. It is not production-ready and is not HIPAA-ready as deployed. If you use it with real patient data or protected health information (PHI), you are responsible for using only HIPAA-eligible services, having a Business Associate Addendum (BAA) with AWS in place, and reviewing and hardening the deployment for your own security and compliance requirements. Use synthetic data for demos.

What the sample does:

- CloudFront and the Application Load Balancer redirect HTTP to HTTPS, and the streaming connection uses WSS with the ACM certificate you provide.
- Only users an administrator creates can sign in (self sign-up is off), and sign-in uses SRP. The Cognito identity pool gives no guest credentials.
- Signed-in users get only the DynamoDB actions the UI calls, on the sample's own tables. All signed-in users share one workspace: each can read and edit every patient, visit and transcript record in the deployment.
- The S3 buckets block public access.
- The WebSocket backend (`/stream`) accepts a connection only with a valid Cognito access token from this deployment's user pool and app client, and only from an allowed browser origin. It rejects other requests before any HealthScribe stream starts or anything is written to S3. `/health` stays open for the load balancer health check.
- The service roles are scoped to what the code calls: the ECS task role can start HealthScribe streams, pass the HealthScribe role and write `audio-recordings/*` in the audio bucket; the Lambda role reads the audio bucket and calls Amazon Nova Micro through its US inference profile; the Step Functions role invokes only this stack's functions.

WebSocket backend settings (set by the CDK stack on the ECS task; set them yourself for a local run of `server/server.mjs`, which refuses to start without them):

| Variable | Value |
|---|---|
| `COGNITO_USER_POOL_ID` | User pool ID (stack output `UserPoolId`) |
| `COGNITO_CLIENT_ID` | App client ID (stack output `UserPoolClientId`) |
| `ALLOWED_ORIGINS` | Comma-separated browser origins, for example `https://d111111abcdef8.cloudfront.net,http://localhost:5173` |

The stack sets `ALLOWED_ORIGINS` to the CloudFront URL. To allow more origins (a custom frontend domain, or `http://localhost:5173` for local development), deploy with `-c extraAllowedOrigins=https://app.example.com,http://localhost:5173`. The frontend sends the token from Amplify `fetchAuthSession` in the `Sec-WebSocket-Protocol` header as `asclepius.v1, <access token>`, so it never appears in a URL or access log.

Known limits you should address before any real use:

- The token is checked when the WebSocket opens. A stream that is already open keeps running after the token expires, and there is no per-user limit on concurrent streams.
- `transcribe:StartMedicalScribeStream` and `route53:ListHostedZones` are granted on `*` because IAM has no resource type for them.
- `asclepius-HLhandler` writes FHIR bundles to a bucket named `asclepius-healthlake`, which this stack does not create. Its permission is limited to that bucket's `fhir-data/` prefix in your own account; create the bucket or change `HEALTHLAKE_BUCKET` if you enable HealthLake.
- The frontend calls DynamoDB directly with Cognito identity pool credentials. Per-user or per-clinic data isolation would need the data behind an authenticated API.
- MFA is off, and DynamoDB point-in-time recovery is on only for the `prod` stage.
- `amplify_outputs.json` (Cognito pool and client IDs) is part of the public web app bundle. That is expected for a single-page app; the IDs are not secrets.

## 🔧 Troubleshooting

### Common Issues and Solutions

#### 1. "Cannot find module 'commander'" Error
**Problem**: You have the npm version of `jq` installed instead of the native binary.

**Solution**:
```bash
npm uninstall -g jq
brew install jq
jq --version  # Should show "jq-1.8.1" or similar
```

#### 2. "Log group already exists" Error
**Problem**: Previous failed deployment left log groups behind.

**Solution**: The CDK stack now provides this automatically with explicit log group management. If you still encounter this:
```bash
# Delete specific log group
aws logs delete-log-group --log-group-name "/aws/lambda/function-name-dev"

# Or clean up all Asclepius log groups
aws logs describe-log-groups --log-group-name-prefix "/aws/lambda/asclepius" \
  --query 'logGroups[].logGroupName' --output text | \
  xargs -I {} aws logs delete-log-group --log-group-name {}
```

#### 3. Container Runtime Issues
**Problem**: CDK can't find Docker/Finch.

**Solutions**:
```bash
# For Finch
finch vm start
export CDK_DOCKER=finch

# For Docker
# Start Docker Desktop application
export CDK_DOCKER=docker

# Verify
docker ps  # or finch ps
```

#### 4. SSL Certificate Issues
**Problem**: Certificate ARN is invalid or not found.

**Solutions**:
```bash
# List available certificates
aws acm list-certificates --region us-east-1

# Request new certificate
aws acm request-certificate \
  --domain-name yourdomain.com \
  --validation-method DNS \
  --region us-east-1
```


### Getting Help

If you encounter issues not covered here:

1. **Check the AWS CloudFormation console** for detailed error messages
2. **Review Amazon CloudWatch logs** for Lambda function errors
3. **Verify your AWS permissions** include all required services
4. **Ensure your AWS account has sufficient limits** for the resources being created

### Clean Deployment

For a completely clean deployment:
```bash
# Delete existing stack (if needed)
aws cloudformation delete-stack --stack-name Asclepius-dev

# Wait for deletion to complete
aws cloudformation wait stack-delete-complete --stack-name Asclepius-dev

# Deploy fresh
cd infrastructure
./deploy.sh dev --certificate-arn <your-cert-arn> --domain-name <your-domain-name>
```

---

**Note**: This system processes sensitive healthcare information. Ensure compliance with relevant healthcare regulations (HIPAA, GDPR, etc.) in your deployment and usage.
