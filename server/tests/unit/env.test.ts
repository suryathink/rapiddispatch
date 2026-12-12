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
      'AWS_ACCESS_KEY_ID: required in production',
      'AWS_SECRET_ACCESS_KEY: required in production',
      'CORS_ORIGIN: required in production',
    ]);
  });

  it('treats blank values as missing', () => {
    expect(productionProblems({ ...valid, AWS_SECRET_ACCESS_KEY: '  ' })).toEqual([
      'AWS_SECRET_ACCESS_KEY: required in production',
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
