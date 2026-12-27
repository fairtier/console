import { createClient } from "@connectrpc/connect"
import { transport } from "./transport"
import { HealthService as WorkspaceHealthService } from "./gen/workspace_health_pb.js"
import { LakekeeperUserService } from "./gen/lakekeeper_user_pb.js"
import { WarehouseService } from "./gen/warehouse_pb.js"
import { SnapshotService } from "./gen/snapshot_pb.js"
import { PipelineService } from "./gen/pipeline_pb.js"
import { PipelineAssistService } from "./gen/pipeline_assist_pb.js"
import { TransformationService } from "./gen/transformation_pb.js"
import { AssistService } from "./gen/assist_pb.js"
import { BoxRepoService } from "./gen/boxrepo_pb.js"
import { DashboardService } from "./gen/dashboard_pb.js"
import { NotificationService } from "./gen/notification_pb.js"
import { QueryService } from "./gen/query_pb.js"
import { DemoService } from "./gen/demo_pb.js"
import { OAuthClientService } from "./gen/oauthclient_pb.js"
import { ConnectionService } from "./gen/connection_pb.js"
import { WorkflowService } from "./gen/workflow_pb.js"
import { AccessTokenService } from "./gen/access_token_pb.js"
import { MachineService } from "./gen/machine_pb.js"
import { MemberService } from "./gen/member_pb.js"
import { AlertWebhookService } from "./gen/alertwebhook_pb.js"
import { AuditService } from "./gen/audit_pb.js"

// One plane, one transport: everything here is served by the workspace's own
// API (see ./transport). Identity, billing and provisioning are not product
// concerns — whoever hosts the workspace owns those, elsewhere.
export { transport, workspaceApiBase } from "./transport"

export const lakekeeperUserClient = createClient(LakekeeperUserService, transport)
export const warehouseClient = createClient(WarehouseService, transport)
export const snapshotClient = createClient(SnapshotService, transport)
export const pipelineClient = createClient(PipelineService, transport)
export const pipelineAssistClient = createClient(PipelineAssistService, transport)
export const transformationClient = createClient(TransformationService, transport)
export const assistClient = createClient(AssistService, transport)
export const boxRepoClient = createClient(BoxRepoService, transport)
// What Rill did with a save to the "rill" repo. Older APIs answer Unimplemented.
export const dashboardClient = createClient(DashboardService, transport)
export const notificationClient = createClient(NotificationService, transport)
export const queryClient = createClient(QueryService, transport)
export const demoClient = createClient(DemoService, transport)
// The workspace's OWN vendor OAuth app (Google, for Sheets). The pipeline
// mirror needs the pair too, so it lives with the workspace.
export const oauthClientClient = createClient(OAuthClientService, transport)
// Workspace-level Connections ("connect Google once"): pipelines reference
// one by id, and the query engine consumes tokens minted from it.
export const connectionClient = createClient(ConnectionService, transport)
// Workflows: ordered pipeline/transformation steps on one schedule.
export const workflowClient = createClient(WorkflowService, transport)
// Workspace access tokens for a person's own MCP client. Served only when the
// box enables MCP; otherwise every call answers Unimplemented.
export const accessTokenClient = createClient(AccessTokenService, transport)
// The machine the workspace runs on, read only (workspace-api 0.71+; older
// APIs answer Unimplemented).
export const machineClient = createClient(MachineService, transport)
// Who the signed-in person is and whether they administer the workspace
// (workspace-api 0.74+, MCP or not; older APIs answer Unimplemented).
export const memberClient = createClient(MemberService, transport)
// The failure webhook (Integrations page): where failed runs are POSTed.
export const alertWebhookClient = createClient(AlertWebhookService, transport)
// The workspace's audit trail, read only (workspace-api 0.63+; older APIs
// answer Unimplemented). What a caller sees is the server's rule: an
// administrator everything, anyone else the changes and their own events.
export const auditClient = createClient(AuditService, transport)
export const workspaceHealthClient = createClient(WorkspaceHealthService, transport)

// Re-export generated types for convenience
export type { ColumnInfo, TableRef, ColumnSchema, ExecuteQueryResponse } from "./gen/query_pb.js"
export type { DemoStatus, LoadDemoProjectResponse, GetDemoStatusResponse } from "./gen/demo_pb.js"
export type { Connection } from "./gen/connection_pb.js"
