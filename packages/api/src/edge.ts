import { alertSourceRouter } from "./router/alertSource";
import { auditLogRouter } from "./router/auditLog";
import { chatSessionRouter } from "./router/chatSession";
import { checkerRouter } from "./router/checker";
import { domainRouter } from "./router/domain";
import { draftRouter } from "./router/draft";
import { environmentVariableRouter } from "./router/environmentVariable";
import { escalationPathRouter } from "./router/escalationPath";
import { externalServiceRouter } from "./router/externalService";
import { feedbackRouter } from "./router/feedback";
import { importRouter } from "./router/import";
import { incidentRouter } from "./router/incident";
import { invitationRouter } from "./router/invitation";
import { maintenanceRouter } from "./router/maintenance";
import { maintenanceWindowRouter } from "./router/maintenanceWindow";
import { memberRouter } from "./router/member";
import { monitorRouter } from "./router/monitor";
import { monitorIncidentRouter } from "./router/monitorIncident";
import { monitorTagRouter } from "./router/monitorTag";
import { notificationRouter } from "./router/notification";
import { oauthRouter } from "./router/oauth";
import { pageRouter } from "./router/page";
import { pageComponentRouter } from "./router/pageComponent";
import { pageSubscriberRouter } from "./router/pageSubscriber";
import { playbookRouter } from "./router/playbook";
import { privateLocationRouter } from "./router/privateLocation";
import { statusPageRouter } from "./router/statusPage";
import { statusReportRouter } from "./router/statusReport";
import { tinybirdRouter } from "./router/tinybird";
import { trackRouter } from "./router/track";
import { userRouter } from "./router/user";
import { workspaceRouter } from "./router/workspace";
import { createTRPCRouter } from "./trpc";

// Deployed to /trpc/edge/**
export const edgeRouter = createTRPCRouter({
  workspace: workspaceRouter,
  monitor: monitorRouter,
  page: pageRouter,
  pageComponent: pageComponentRouter,
  statusReport: statusReportRouter,
  domain: domainRouter,
  externalService: externalServiceRouter,
  user: userRouter,
  notification: notificationRouter,
  invitation: invitationRouter,
  monitorIncident: monitorIncidentRouter,
  incident: incidentRouter,
  alertSource: alertSourceRouter,
  escalationPath: escalationPathRouter,
  pageSubscriber: pageSubscriberRouter,
  tinybird: tinybirdRouter,
  monitorTag: monitorTagRouter,
  maintenance: maintenanceRouter,
  maintenanceWindow: maintenanceWindowRouter,
  playbook: playbookRouter,
  draft: draftRouter,
  environmentVariable: environmentVariableRouter,
  member: memberRouter,
  checker: checkerRouter,
  feedback: feedbackRouter,
  track: trackRouter,
  statusPage: statusPageRouter,
  privateLocation: privateLocationRouter,
  import: importRouter,
  auditLog: auditLogRouter,
  chatSession: chatSessionRouter,
  oauth: oauthRouter,
});
