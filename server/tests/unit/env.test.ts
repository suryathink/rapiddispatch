import { productionProblems } from '@/config/env';

// A complete, valid production configuration (made-up values).
const valid = {
  DATABASE_URL: 'postgresql://user:pass@ep-example-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require',
  SQS_QUEUE_URL: 'https://sqs.ap-south-1.amazonaws.com/123456789012/rapiddispatch-events',
  AWS_REGION: 'ap-south-1',
  AWS_ACCESS_KEY_ID: 'AKIAEXAMPLEKEY',
  AWS_SECRET_ACCESS_KEY: 'example-secret',
  CORS_ORIGIN: 'https://rapiddispatch.example.com',
};

describe('productionProblems', () => {
  it('accepts a complete production configuration', () => {
    expect(productionProblems(valid)).toEqual([]);
  });

  it('lists every missing setting at once', () => {
    expect(productionProblems({})).toEqual([
      'DATABASE_URL: required in production',
      'SQS_QUEUE_URL: required in production',
      'AWS_REGION: required in production',
      'CORS_ORIGIN: required in production',
    ]);
  });

  it('accepts no AWS keys at all: on EC2 the IAM role provides the credentials', () => {
    const { AWS_ACCESS_KEY_ID: _id, AWS_SECRET_ACCESS_KEY: _secret, ...withoutKeys } = valid;
    expect(productionProblems(withoutKeys)).toEqual([]);
  });

  it('rejects only one of the two AWS keys (blank counts as missing)', () => {
    expect(productionProblems({ ...valid, AWS_SECRET_ACCESS_KEY: '  ' })).toEqual([
      "AWS_SECRET_ACCESS_KEY: set both AWS keys, or neither to use the server's IAM role (on EC2)",
    ]);
    expect(productionProblems({ ...valid, AWS_ACCESS_KEY_ID: undefined })).toEqual([
      "AWS_ACCESS_KEY_ID: set both AWS keys, or neither to use the server's IAM role (on EC2)",
    ]);
  });

  it('rejects a LocalStack endpoint', () => {
    const problems = productionProblems({ ...valid, AWS_ENDPOINT_URL: 'http://localhost:4566' });
    expect(problems).toEqual([expect.stringMatching(/^AWS_ENDPOINT_URL: must not be set/)]);
  });

  it('rejects a LocalStack queue URL', () => {
    const problems = productionProblems({
      ...valid,
      SQS_QUEUE_URL: 'http://localhost:4566/000000000000/rapiddispatch-events',
    });
    expect(problems).toEqual([expect.stringMatching(/^SQS_QUEUE_URL: must be a real AWS queue URL/)]);
  });

  it('rejects the LocalStack dummy keys', () => {
    const problems = productionProblems({ ...valid, AWS_ACCESS_KEY_ID: 'test', AWS_SECRET_ACCESS_KEY: 'test' });
    expect(problems).toEqual([expect.stringMatching(/"test" is the LocalStack dummy key/)]);
  });

  it('rejects a local database', () => {
    const problems = productionProblems({
      ...valid,
      DATABASE_URL: 'postgres://postgres:postgres@localhost:5433/rapiddispatch',
    });
    expect(problems).toEqual([expect.stringMatching(/^DATABASE_URL: points at a local database/)]);
  });
});
