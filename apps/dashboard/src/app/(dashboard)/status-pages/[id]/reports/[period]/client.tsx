"use client";

import { Info } from "@openstatus/icons";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@openstatus/ui/components/ui/alert-dialog";
import { Badge } from "@openstatus/ui/components/ui/badge";
import { Button } from "@openstatus/ui/components/ui/button";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Link } from "@/components/common/link/link";
import { Note } from "@/components/common/note/note";
import {
  MetricStrip,
  MetricStripAside,
  MetricStripItem,
  MetricStripLabel,
  MetricStripRow,
  MetricStripValue,
} from "@/components/content/chart/metric-strip";
import { ComponentListName } from "@/components/content/detail/component-list";
import {
  EventGroup,
  EventGroupCount,
  EventGroupHeader,
  EventGroupHint,
  EventGroupTitle,
} from "@/components/content/detail/event-group";
import { EventList, EventRow } from "@/components/content/detail/event-list";
import { ProcessMessage } from "@/components/content/detail/process-message";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardSeparator,
  FormCardTitle,
} from "@/components/content/form/card";
import {
  OptionCard,
  OptionCardText,
} from "@/components/content/form/option-card";
import { HistoryFigure } from "@/components/content/history/history";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionHeaderActions,
  SectionHeaderRow,
  SectionTitle,
} from "@/components/content/layout/section";
import { formatSlaTarget } from "@/data/sla-policies.client";
import { monthKeyToFullLabel } from "@/data/status-page-history";
import { formatDurationShort, inTimeZone } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

type Span = { from: Date; to: Date };

function ReportList<T extends Span>({
  id,
  title,
  hint,
  items,
  timeZone,
  name,
  detail,
}: {
  id: string;
  title: string;
  hint?: string;
  items: T[];
  timeZone: string;
  name: (item: T) => string;
  detail?: (item: T) => string | null;
}) {
  if (items.length === 0) return null;
  const at = (date: Date) => format(inTimeZone(date, timeZone), "MMM d, HH:mm");
  return (
    <Section id={id}>
      <EventGroup>
        <EventGroupHeader>
          <EventGroupTitle>
            {title}
            <EventGroupCount>{items.length}</EventGroupCount>
          </EventGroupTitle>
          {hint ? <EventGroupHint>{hint}</EventGroupHint> : null}
        </EventGroupHeader>
        <EventList>
          {items.map((item) => {
            const extra = detail?.(item);
            return (
              <EventRow
                key={`${name(item)}-${item.from.getTime()}-${item.to.getTime()}`}
                layout="line"
              >
                <ComponentListName>{name(item)}</ComponentListName>
                <Stack
                  as="span"
                  direction="row"
                  align="center"
                  gap="3"
                  shrink={false}
                  push
                >
                  {extra ? (
                    <HistoryFigure tone="muted" show="wide">
                      {extra}
                    </HistoryFigure>
                  ) : null}
                  <HistoryFigure tone="muted">
                    {at(item.from)} – {at(item.to)}
                  </HistoryFigure>
                  <HistoryFigure column>
                    {formatDurationShort(
                      item.to.getTime() - item.from.getTime(),
                    )}
                  </HistoryFigure>
                </Stack>
              </EventRow>
            );
          })}
        </EventList>
      </EventGroup>
    </Section>
  );
}

export function Client() {
  const { id, period } = useParams<{ id: string; period: string }>();
  const pageId = Number.parseInt(id);
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const subject = { type: "page" as const, entityId: pageId, period };

  const { data, error } = useQuery({
    ...trpc.slaReport.get.queryOptions(subject),
    retry: false,
  });
  const { data: members } = useQuery(trpc.member.list.queryOptions());

  // null: follow the stored notes and the default recipients
  const [notesInput, setNotesInput] = useState<string | null>(null);
  const [picked, setPicked] = useState<number[] | null>(null);
  const [shownVersion, setShownVersion] = useState<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: trpc.slaReport.pathKey() });
  const createMutation = useMutation(trpc.slaReport.create.mutationOptions());
  const updateMutation = useMutation(trpc.slaReport.update.mutationOptions());
  const deleteMutation = useMutation(trpc.slaReport.delete.mutationOptions());
  const publishMutation = useMutation(trpc.slaReport.publish.mutationOptions());

  if (error) {
    return (
      <SectionGroup>
        <Section id="sla-report">
          <SectionHeader>
            <SectionTitle>SLA report</SectionTitle>
            <SectionDescription>
              {errorMessage(error, "This report cannot be shown.")}
            </SectionDescription>
          </SectionHeader>
          <Text as="div">
            <Link href={`/status-pages/${id}/history`}>Back to History</Link>
          </Text>
        </Section>
      </SectionGroup>
    );
  }
  if (!data || !members) return null;

  const { live, draft, published } = data;
  const latest = published[0] ?? null;
  // a draft, or a period never published, is edited; otherwise a version is read
  const editing = draft !== null || latest === null;
  const shown = editing
    ? null
    : (published.find((r) => r.snapshot?.version === shownVersion) ?? latest);
  const snapshot = shown?.snapshot;
  const figures = snapshot?.type === "page" ? snapshot : live;
  const timeZone = figures.timeZone;

  const storedNotes = draft?.notes ?? "";
  const notes = notesInput ?? storedNotes;
  const defaultRecipients =
    latest?.snapshot?.sentTo.map((r) => r.userId) ??
    members.filter((m) => m.role === "owner").map((m) => m.user.id);
  const recipients = picked ?? defaultRecipients;
  const nextVersion = published.length + 1;
  const missingNotes = !live.met && !notes.trim();
  const busy =
    createMutation.isPending ||
    updateMutation.isPending ||
    publishMutation.isPending ||
    deleteMutation.isPending;

  /** The draft row holding the notes as typed; created on first use. */
  async function saveDraft() {
    if (!draft) {
      return createMutation.mutateAsync({ ...subject, notes });
    }
    if (notes !== storedNotes) {
      return updateMutation.mutateAsync({ id: draft.id, notes });
    }
    return draft;
  }

  function run(promise: Promise<unknown>, success: string) {
    toast.promise(promise, {
      loading: "Saving...",
      success,
      error: (e) => errorMessage(e, "Something went wrong"),
    });
    return promise
      .then(async () => {
        setNotesInput(null);
        await invalidate();
      })
      .catch((e) => console.error(e));
  }

  return (
    <SectionGroup>
      <Section id="sla-report">
        <SectionHeaderRow>
          <SectionHeader>
            <SectionTitle>
              SLA report · {monthKeyToFullLabel(period)}
            </SectionTitle>
            <SectionDescription>
              {figures.entity.name}, judged against {figures.policy.name} (
              {formatSlaTarget(figures.policy.target)}). Times in {timeZone}.
            </SectionDescription>
          </SectionHeader>
          {!editing ? (
            <SectionHeaderActions>
              <Button
                data-section="action"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  run(
                    createMutation.mutateAsync(subject),
                    "New version started",
                  )
                }
              >
                Start new version
              </Button>
            </SectionHeaderActions>
          ) : null}
        </SectionHeaderRow>
        <Text as="div">
          {shown?.publishedAt && snapshot ? (
            <>
              <Badge variant="outline">Version {snapshot.version}</Badge>{" "}
              Published {format(shown.publishedAt, "MMM d, yyyy")}
              {snapshot.sentTo.length > 0
                ? `, sent to ${snapshot.sentTo.map((r) => r.email).join(", ")}`
                : ", not sent to anyone"}
              . The figures are frozen.
            </>
          ) : (
            <>
              <Badge variant="secondary">
                {latest ? `Draft of version ${nextVersion}` : "Draft"}
              </Badge>{" "}
              The figures are live and change until the report is published.
            </>
          )}
        </Text>
        {published.length > 1 || (editing && latest) ? (
          <Text as="div" tone="muted">
            Published versions:{" "}
            {published.map((r, i) => (
              <Text key={r.id}>
                {i > 0 ? ", " : ""}
                {editing ? (
                  `${r.snapshot?.version} (${r.publishedAt ? format(r.publishedAt, "MMM d") : ""})`
                ) : (
                  <Link
                    href="#sla-report"
                    onClick={() => setShownVersion(r.snapshot?.version ?? null)}
                  >
                    {r.snapshot?.version} (
                    {r.publishedAt ? format(r.publishedAt, "MMM d") : ""})
                  </Link>
                )}
              </Text>
            ))}
            {editing && latest ? ". Discard the draft to read them." : "."}
          </Text>
        ) : null}
        {editing && !live.closed ? (
          <Note size="sm">
            <Info />
            This period is still running. It can be published once it has ended.
          </Note>
        ) : null}
        <MetricStrip>
          <MetricStripRow>
            <MetricStripItem>
              <MetricStripLabel>Availability</MetricStripLabel>
              <MetricStripValue>
                {figures.met ? (
                  `${figures.availability}%`
                ) : (
                  <Text tone="destructive">{figures.availability}%</Text>
                )}
                <MetricStripAside wide below>
                  target {formatSlaTarget(figures.policy.target)},{" "}
                  {figures.met ? "met" : "missed"}
                </MetricStripAside>
              </MetricStripValue>
            </MetricStripItem>
            <MetricStripItem>
              <MetricStripLabel>Downtime</MetricStripLabel>
              <MetricStripValue>
                {figures.downtimeMs > 0
                  ? formatDurationShort(figures.downtimeMs)
                  : "—"}
                <MetricStripAside wide below>
                  of {formatDurationShort(figures.totalMs)}
                </MetricStripAside>
              </MetricStripValue>
            </MetricStripItem>
            {[
              ["Counted", figures.outages.length],
              ["Excused", figures.excused.length],
              ["Maintenances", figures.maintenances.length],
              ["Windows", figures.windows.length],
            ].map(([label, value]) => (
              <MetricStripItem key={label}>
                <MetricStripLabel>{label}</MetricStripLabel>
                <MetricStripValue>{value}</MetricStripValue>
              </MetricStripItem>
            ))}
          </MetricStripRow>
        </MetricStrip>
      </Section>

      <Section id="notes">
        <FormCard id="sla-report-notes">
          <FormCardHeader>
            <FormCardTitle>Notes</FormCardTitle>
            <FormCardDescription>
              What the reader should know about this period. For a missed
              target: the cause and the corrective actions, with dates.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardSeparator />
          <FormCardContent last={!editing}>
            {editing ? (
              <Textarea
                rows={8}
                aria-label="Notes"
                placeholder="Markdown is supported."
                value={notes}
                onChange={(event) => setNotesInput(event.target.value)}
              />
            ) : shown?.notes ? (
              <ProcessMessage value={shown.notes} />
            ) : (
              <Text tone="muted">No notes.</Text>
            )}
          </FormCardContent>
          {editing ? (
            <FormCardFooter>
              <FormCardFooterInfo>
                {live.met
                  ? "Optional when the target was met."
                  : "Required: the target was missed."}
              </FormCardFooterInfo>
              <Stack direction="row" gap="2">
                {draft ? (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      run(
                        deleteMutation.mutateAsync({ id: draft.id }),
                        "Draft discarded",
                      )
                    }
                  >
                    Discard draft
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || (draft !== null && notes === storedNotes)}
                  onClick={() => run(saveDraft(), "Saved")}
                >
                  Save draft
                </Button>
              </Stack>
            </FormCardFooter>
          ) : null}
        </FormCard>
      </Section>

      <ReportList
        id="counted-downtime"
        title="Counted downtime"
        hint="Outages and status-report impacts in the figure"
        items={figures.outages}
        timeZone={timeZone}
        name={(o) => o.component}
        detail={(o) =>
          o.weight < 1 ? `counted ${Math.round(o.weight * 100)}%` : null
        }
      />
      <ReportList
        id="excused-outages"
        title="Excused outages"
        hint="Left out of the figure"
        items={figures.excused}
        timeZone={timeZone}
        name={(e) => e.component}
        detail={(e) => e.reason ?? "no reason given"}
      />
      <ReportList
        id="announced-maintenance"
        title="Announced maintenance"
        hint="From the status page"
        items={figures.maintenances}
        timeZone={timeZone}
        name={(m) => m.title}
        detail={(m) =>
          `announced ${Math.max(0, Math.round((m.from.getTime() - m.createdAt.getTime()) / 3_600_000))} h ahead`
        }
      />
      <ReportList
        id="maintenance-windows"
        title="Maintenance windows"
        hint="Internal, on the page's monitors"
        items={figures.windows}
        timeZone={timeZone}
        name={(w) => w.title}
        detail={(w) => (w.mode === "pause" ? "checks paused" : "checks kept")}
      />

      {editing ? (
        <Section id="publish">
          <FormCard id="sla-report-publish">
            <FormCardHeader>
              <FormCardTitle>Publish and send</FormCardTitle>
              <FormCardDescription>
                Publishing freezes the figures above as version {nextVersion}{" "}
                and mails the report to the members you pick. Pass it on to your
                customer from there.
              </FormCardDescription>
            </FormCardHeader>
            <FormCardSeparator />
            <FormCardContent>
              <Grid gap="2">
                {members.map((member) => {
                  const key = `sla-report-recipient-${member.user.id}`;
                  return (
                    <OptionCard key={member.user.id} htmlFor={key}>
                      <Checkbox
                        id={key}
                        checked={recipients.includes(member.user.id)}
                        onCheckedChange={(next) =>
                          setPicked(
                            next === true
                              ? [...recipients, member.user.id]
                              : recipients.filter((v) => v !== member.user.id),
                          )
                        }
                      />
                      <OptionCardText>
                        <Text weight="medium">
                          {member.user.name ?? member.user.email}
                        </Text>
                        <Text size="xs" tone="muted" font="mono" truncate>
                          {member.user.email}
                        </Text>
                      </OptionCardText>
                    </OptionCard>
                  );
                })}
              </Grid>
            </FormCardContent>
            <FormCardFooter>
              <FormCardFooterInfo>
                {!live.closed
                  ? "The period has not ended yet."
                  : missingNotes
                    ? "Add notes first: the target was missed."
                    : `${recipients.length} ${recipients.length === 1 ? "recipient" : "recipients"}. A published report cannot be changed, only followed by a new version.`}
              </FormCardFooterInfo>
              <Button
                type="button"
                disabled={busy || !live.closed || missingNotes}
                onClick={() => setConfirmOpen(true)}
              >
                Publish
              </Button>
            </FormCardFooter>
          </FormCard>
          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Publish the report for {monthKeyToFullLabel(period)}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {live.availability}% against{" "}
                  {formatSlaTarget(live.policy.target)},{" "}
                  {live.met ? "met" : "missed"}. The figures and notes are
                  frozen as version {nextVersion} and mailed to{" "}
                  {recipients.length}{" "}
                  {recipients.length === 1 ? "member" : "members"}. This cannot
                  be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  disabled={busy}
                  onClick={() => {
                    setShownVersion(null);
                    void run(
                      saveDraft().then((saved) =>
                        publishMutation.mutateAsync({
                          id: saved?.id ?? draft?.id ?? 0,
                          recipientUserIds: recipients,
                        }),
                      ),
                      "Report published",
                    );
                  }}
                >
                  Publish
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </Section>
      ) : null}
    </SectionGroup>
  );
}
