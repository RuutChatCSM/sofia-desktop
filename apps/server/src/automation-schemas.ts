// The packaged app does not carry @sofia/types, which is TypeScript source.
// The build bundles this file so its schemas ship inside the server; import
// them from here, never from @sofia/types at runtime.
export { automationModelSchema, automationScheduleSchema } from "@sofia/types/automations";
