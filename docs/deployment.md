# AWS deployment guide: optional SAM stack

For the existing Sydney function, follow the [ZIP update instructions](../README.md#update-the-existing-function). SAM creates a named function and log group; a new stack cannot take ownership of existing resources just by matching names. Deployment can incur charges. Only run cloud steps after approving cost, region and account. Do not commit credentials. Use AWS CLI SSO or an approved profile. Local mode needs none of these steps.

1. Install AWS CLI, SAM CLI and Docker. Use a clean checkout so local SQLite files, logs and tests containing private data are not packaged. Follow the [account deployment guide](AUTH.md) for required Cognito parameters and OAuth setup. Stage the Lambda allowlist first; never package the working backend directory. The template uses Python 3.12 and Linux wheels. From the project root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\infrastructure\stage.ps1
sam validate --lint --template-file infrastructure/template.yaml
sam build --use-container --template-file infrastructure/template.yaml
# Only with approval:
sam deploy --guided --stack-name dhundh --region ap-southeast-2 --capabilities CAPABILITY_IAM
```

2. Set FrontendOrigin to the exact HTTPS frontend origin (no trailing slash), or keep the default DHUNDH Amplify origin. Review the change set before confirming. Record the Endpoint output. The Lambda role can read/write/scan its table, write only weather and analysis object prefixes and stream logs into the stack log group.
3. In Amplify Hosting connect the approved repository branch, select the repository root and the included amplify.yml. Use a build image with Node 24. Set VITE_API_URL to the Endpoint without a trailing slash. Vite exposes that value publicly; never put credentials in frontend variables. Do not rewrite vector tile paths or JavaScript requests to HTML. After obtaining the domain, update the SAM origin and redeploy if needed.
4. Smoke test GET /api/health, GET /api/demo/scenario, a future live analysis and a signed-in report from the exact frontend origin. Confirm the TTL attributes, weather and analysis S3 prefixes, log events and Lambda error alarm. The alarm covers invocation failures; inspect application logs for handled 502s. Add budget alerts and API monitoring before public use.
5. Review retention: CloudWatch 14 days, S3 lifecycle 30 days. The separate profile table stores user-specific data and the private avatar bucket stores photos. Cognito is retained on stack deletion. For teardown, remove Amplify hosting separately and empty the snapshot bucket only after retaining needed data, then use SAM deletion for the stack.

Local configuration: see [environment example](../.env.example). Set backend variables in PowerShell before starting; Vite reads frontend/.env.local. Leave TABLE and BUCKET unset locally. Local API endpoints are proxied automatically. To substitute a production routing service use an OSRM-compatible driving URL ending in a slash. The weather URL must accept the Open-Meteo hourly forecast schema.