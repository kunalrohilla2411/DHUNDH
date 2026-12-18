# DHUNDH accounts · Windows setup

The steps below describe optional account provisioning, not a routine update to the existing Lambda. Use local mode to avoid AWS charges. Run commands from the repository root.

## 1. Local development, no AWS account

Use one command at a time, from the project root, then open http://localhost:5173/. Stop the running instance before switching modes.

~~~powershell
# Local account simulator (fake credentials only)
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1 -MockAuth
# Or normal mode, guest only if the pool is not configured
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
~~~

Mock requires a local Vite development build, localhost, no configured pool or remote API, and the explicit app.dev backend. Keep the development server loopback-only. The amber LOCAL MOCK banner identifies it. Use a made-up address, choose Create Account, and enter the local test code shown on screen. Google is a simulated identity. No messages are sent. The simulator stores Argon2 password hashes and hashed session identifiers in backend/local.db. It is not an identity provider or a production security boundary. The normal backend does not register these endpoints. Never use real passwords in mock mode.

Guest mode retains maps, live search, forecasts, planning, simulation and local bookmarks. Bookmarks and recent searches remain on this browser, never imported into another account. Community reports are public for two hours; submission, personal history, profile and cloud storage require sign-in.

## 2. Decide on the URLs and region before deploying

Example: ap-southeast-2 (Sydney), stack dhundh, domain prefix dhundh-youruniqueid. Replace the prefix with a unique lowercase DNS label. Set FrontendOrigin to http://localhost:5173 for the first local UI test against a deployed API, or your exact HTTPS origin, **without** a trailing slash. For isolated stacks, give the function and log group unique names before provisioning. The SAM template registers the origin plus / as both callback and logout URL, and allows that origin plus localhost and 127.0.0.1 on port 5173 for API CORS. Local browser testing with a deployed API still uses AWS resources.

## 3. Optional Google login (not the Google Maps key)

1. In Google Cloud Console select a project → Google Auth Platform → Branding. Set app name DHUNDH, support email and developer contact. Set Audience to External for a personal project, keep Testing and add your Google account under Test users. Under Data Access use openid, email and profile only.
2. Go to Clients → Create client → Web application. Use the **Cognito** origin https://dhundh-youruniqueid.auth.ap-southeast-2.amazoncognito.com under Authorized JavaScript origins. Under Authorized redirect URIs add exactly https://dhundh-youruniqueid.auth.ap-southeast-2.amazoncognito.com/oauth2/idpresponse (no trailing slash). Substitute your prefix and region. The frontend URL is the Cognito app callback, **not** Google's redirect URI.
3. Copy the Google OAuth client ID and secret into AWS Secrets Manager in that region, Store a new secret → Other type of secret → key/value pairs named client_id and client_secret, secret name dhundh/google-oauth. This service has a cost. Do not paste the secret into the app, Vite, a command, chat, or Git. Give the CloudFormation deployment role permission to read this specific secret (and decrypt if using a customer-managed KMS key). The runtime Lambda does not need it.
4. Set GoogleSecretName to dhundh/google-oauth at deployment. Leave it **empty** for email-only. When rotating the secret, update the IdP resource as well; changing only the secret value doesn't refresh an existing CloudFormation dynamic reference.
5. See [AWS social provider setup](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-social-idp.html). Google login is distinct from Maps. Never reuse the Maps demo credential. Cognito does not link matching local/Google emails here. Resolve alias conflicts through the original sign-in method; never transfer a verified alias automatically.

## 4. Create Cognito and the API with SAM — only after cost approval

Use AWS CLI v2 with an approved SSO profile, AWS SAM CLI and Docker Desktop. No long-lived AWS access keys in the project. Review [Cognito pricing](https://aws.amazon.com/cognito/pricing/) and budget alarms first. DynamoDB, Lambda, API Gateway, S3, monitoring, hosting, Secrets Manager and message delivery may incur charges. Select your AWS profile and verify the account before deploying.

~~~powershell
aws sso login --profile YOUR_PROFILE
$env:AWS_PROFILE = "YOUR_PROFILE"
aws sts get-caller-identity
powershell -NoProfile -ExecutionPolicy Bypass -File .\infrastructure\stage.ps1
sam validate --lint --template-file infrastructure/template.yaml
sam build --use-container --template-file infrastructure/template.yaml
sam deploy --guided --stack-name dhundh --region ap-southeast-2 --capabilities CAPABILITY_IAM
~~~

Repeat staging before every build. It excludes the mock API, local database, logs, secrets and tests. Choose FrontendOrigin and DomainPrefix from step 2, GoogleSecretName from step 3 or blank, EnableSms=false. Allow IAM role creation only after reviewing the change set. The public catch-all route is intentional for maps and forecasts; private routes use the JWT authorizer and are checked again by Lambda. Never disable backend checks. Record stack outputs Endpoint, PoolId, ClientId and AuthDomain.

Do **not** create a second user pool manually. In Cognito → User pools → the stack pool, verify:

- Username sign-in with email and phone aliases, case insensitive, self-registration, email verification by code, verified email recovery first. The app generates unique internal usernames and never forces alias takeover. [Alias semantics](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html).
- App client: public (no client secret), SRP and refresh, user existence protection and token revocation. Access/ID lifetime 15 minutes; refresh seven days. Default Cognito email delivery has low quotas. Configure verified SES sending and request production access before volume use.
- Branding → Domain: stack prefix. App client login pages: authorization code, callback and logout URL with trailing slash. Scopes openid, email, profile, aws.cognito.signin.user.admin. Google enabled only with the secret, mapping name, email and email_verified. Amplify handles state and PKCE. Verify sender delivery and redirect allowlists with real test users.

## 5. Configure the frontend and deploy

Edit **E:\Kunal\Dhundh\frontend\.env.local** (template: frontend/.env.example). Restart Vite after changes. Keep existing Maps settings. Example, substituting actual stack outputs:

~~~dotenv
VITE_AWS_REGION=ap-southeast-2
VITE_COGNITO_USER_POOL_ID=<PoolId>
VITE_COGNITO_CLIENT_ID=<ClientId>
VITE_COGNITO_DOMAIN=<AuthDomain>
VITE_AUTH_REDIRECT_URL=http://localhost:5173/
VITE_AUTH_LOGOUT_URL=http://localhost:5173/
VITE_AUTH_GOOGLE=1
VITE_AUTH_SMS=0
VITE_API_URL=<Endpoint>
~~~

Use the bare domain without https:// for AuthDomain and no trailing slash for Endpoint. Set VITE_AUTH_GOOGLE=0 if no Google provider. Start normally, not -MockAuth. E:\Kunal\Dhundh\.env remains backend-only; keep GOOGLE_MAPS_DEMO_KEY there, never in Vite. Lambda does not read this local file. SAM injects COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID, USER_TABLE, AVATAR_BUCKET, TABLE, BUCKET and ORIGINS. Lambda uses its execution role. The deployed API uses open maps unless you configure the existing supported Maps environment separately. See [Maps](google-maps.md).

For hosting, use Node 24, run npm.cmd ci then npm.cmd run build in frontend, and serve frontend/dist over HTTPS or connect the repository to Amplify Hosting using amplify.yml. Set those public Vite variables in build settings with **both** redirect URLs changed to the actual HTTPS site plus /. Update FrontendOrigin in SAM to that site without /, rebuild and redeploy. Never set mock flags on hosting. Test direct refresh, redirect, email confirmation, sign-out and invalid access tokens. Apply a restrictive CSP compatible with your configured map providers, no third-party analytics on callbacks, TLS, and do not enable API body, Authorization or callback query logging. Review the prototype privacy notice before public launch.

## 6. SMS is off by default

SMS is billed separately per destination, message segment, carrier and origination requirements; a free Cognito allowance does not make SMS free. In the appropriate SNS/AWS End User Messaging SMS region verify sandbox destinations, configure origination identities, set spending limits and request production access before sending to unverified numbers. For Indian local routing review DLT entity, header and message-template registration requirements. If using an alternate SNS region, adjust the pool SMS configuration accordingly. Only after approval update the stack EnableSms=true (creates the Cognito SMS publishing role and phone verification/recovery), then VITE_AUTH_SMS=1 and rebuild. Recovery uses an eligible verified channel; Google-only users should use Google recovery. [AWS SMS configuration](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-sms-settings.html) · [Current SMS prices](https://aws.amazon.com/end-user-messaging/pricing/).

## 7. Checks and security boundaries

With mock running in another terminal:

~~~powershell
Set-Location backend
..\.venv\Scripts\python -m pytest -q
Set-Location ..\frontend
npx.cmd playwright install chromium
npm.cmd run test:auth
node check-oauth.mjs
npm.cmd test
node check-demo-key.mjs
node check-places.mjs
node check-alternative.mjs
npm.cmd run build
~~~

The OAuth test intercepts authorization, token and API requests. It validates Amplify's callback and PKCE, not a live Google account. Backend tests separately validate signed JWTs, issuer, expiration, token type, scope, client, invalid signatures and partition isolation. Live AWS, S3, IAM, SMS, SES, hosted sign-out and Google consent require external verification.

Protected requests use explicit bearer headers with credentials omitted, not ambient cookies. There is no app cookie session or cookie CSRF token. Amplify uses session storage normally and browser local storage for Remember me. These tokens are accessible to same-origin JavaScript; this is not an HttpOnly BFF. Never run untrusted scripts. API Gateway checks audience/scope and throttles; FastAPI verifies Cognito access tokens and calls GetUser to check revocation. Account keys come from signed sub only. Profile photos are re-encoded and retrieved with authentication. Current sign-in time and logout-all are supported, not a list of all active devices. Password changes require the old password. Deletion needs a fresh login within five minutes and typed confirmation. Public reports expire independently. Cognito manages production OTP limits, with a UI resend delay. Per-process API limits supplement gateway throttling; use distributed abuse controls before broad release.

Cloud teardown requires a retention decision: the pool is retained, private data and snapshots can reside in nonempty buckets, and the externally managed Google secret and hosting are separate. Do not remove any without authorization.
