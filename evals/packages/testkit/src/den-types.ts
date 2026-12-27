// The Den server harness lived under ee/ and now lives in sofia-cloud.
// The desktop eval specs still pass a Den-like fixture around, so this keeps the
// contract without importing a deleted module. Remove once those specs move too.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Den = any;
