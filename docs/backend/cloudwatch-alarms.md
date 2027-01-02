# CloudWatch alarms runbook (#129, #142)

Definitions live in `docs/backend/cost-alerts.json` and are
test-pinned to `COST_ALERTS` in code. This runbook is the apply
path. Applying needs an SNS topic and account changes in AWS, so
it is a browser/CLI provisioning step for the parent agent, not
something code can do. No analytics or error transport is
enabled by these alarms.

Cost note: CloudWatch standard alarms are free for the first 10
per account; SNS email notifications are effectively free at this
volume. The $5/month budget alerts already exist (#141). Confirm
current pricing in the console before applying; do not create
paid resources beyond one SNS topic and three alarms.

## Alarms

| Alarm | Metric | Threshold | Meaning |
| --- | --- | --- | --- |
| `culdei-dynamo-consumed-read-capacity` | `AWS/DynamoDB` `ConsumedReadCapacityUnits`, TableName `culdei`, Sum, 3600s | > 1,000,000 | Abuse-shaped reads; check rate limiting and cache |
| `culdei-dynamo-throttled-requests` | `AWS/DynamoDB` `ThrottledRequests`, TableName `culdei`, Sum, 300s | > 0 | Users see errors; check hot partition or publish loop |
| `culdei-amplify-5xx` | `AWS/AmplifyHosting` `5xxErrors`, App `culdei`, Branch `main`, Sum, 300s | > 10 | Compute errors; check `/api/health` and recent deploy |

Treat missing data as not breaching for all three: a quiet site
must not page anyone.

## Apply (us-east-1)

1. Create SNS topic `culdei-alarms`, subscribe the owner email,
   confirm the subscription from the inbox.
2. Create each alarm above with the topic as the ALARM action.
   CLI shape (replace the topic ARN):

```bash
aws cloudwatch put-metric-alarm \
  --alarm-name culdei-dynamo-throttled-requests \
  --namespace AWS/DynamoDB \
  --metric-name ThrottledRequests \
  --dimensions Name=TableName,Value=culdei \
  --statistic Sum --period 300 --evaluation-periods 1 \
  --threshold 0 --comparison-operator GreaterThanThreshold \
  --treat-missing-data notBreaching \
  --alarm-actions <SNS_TOPIC_ARN> --region us-east-1
```

Repeat with each row of the table. The Amplify alarm dimensions
are `Name=App,Value=culdei` and `Name=Branch,Value=main`; verify
the dimension names in the console metric picker before saving,
and record what was actually used here.

3. Verify: each alarm shows state OK or Insufficient data (never
   ALARM on a quiet site), the SNS subscription is confirmed, and
   a test notification arrives.
4. Record the applied date and topic ARN (no account secrets) in
   `docs/launch-readiness.md` and flip the checklist row to Done.

## Response

- Read capacity: review usage within one business day; check
  `/api/places` and calculate rate limits before raising anything.
- Throttled: same day; a hot partition or publish loop is a bug,
  not a capacity purchase. Do not switch billing mode without
  Donray approval (spending decision).
- Amplify 5xx: check health, latest deploy, and corrections
  intake; roll back the deploy before debugging in place.
