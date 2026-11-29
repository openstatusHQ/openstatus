"use client";

import {
  AVAILABLE_REGIONS,
  type Region,
  regionDict,
} from "@openstatus/regions";
import { Grid, GridItem } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useTransition,
} from "react";

import {
  ToolButton,
  ToolButtonLink,
  ToolForm,
  ToolInput,
  ToolSelect,
} from "@/components/content/tool/form";
import {
  ToolCta,
  ToolCtaAction,
  ToolCtaBody,
  ToolCtaTitle,
  ToolNote,
} from "@/components/content/tool/page";
import {
  ToolLegendChip,
  ToolStatusSquare,
  type ToolTone,
} from "@/components/content/tool/status";
import {
  ToolProviderIcon,
  ToolTable,
  ToolTableBody,
  ToolTableCaption,
  ToolTableCell,
  ToolTableHead,
  ToolTableHeader,
  ToolTableRow,
} from "@/components/content/tool/table";

import {
  latencyFormatter,
  regionFormatter,
} from "../../../../lib/checker/utils";
import { APP_URL } from "../../../../lib/metadata/shared-metadata";
import { toast } from "../../../../lib/toast";
import {
  type CheckerFailure,
  type CheckerSuccess,
  parseCheckerLine,
  splitStreamLines,
} from "./parse";
import { searchParamsParsers } from "./search-params";
import { handleExportCSV } from "./utils";

type Values = CheckerSuccess;

type CheckerContextType = {
  values: Values[];
  setValues: React.Dispatch<React.SetStateAction<Values[]>>;
  failures: CheckerFailure[];
  setFailures: React.Dispatch<React.SetStateAction<CheckerFailure[]>>;
  id: string | null;
  setId: React.Dispatch<React.SetStateAction<string | null>>;
  // URL the current `values` belong to, for the monitor CTA.
  url: string | null;
  setUrl: React.Dispatch<React.SetStateAction<string | null>>;
};

const CheckerContext = createContext<CheckerContextType>({
  values: [],
  setValues: () => {},
  failures: [],
  setFailures: () => {},
  id: null,
  setId: () => {},
  url: null,
  setUrl: () => {},
});

export function CheckerProvider({
  children,
  defaultValues = [],
  defaultUrl = null,
}: {
  children: React.ReactNode;
  defaultValues?: Values[];
  defaultUrl?: string | null;
}) {
  const [values, setValues] = useState<Values[]>(defaultValues);
  const [failures, setFailures] = useState<CheckerFailure[]>([]);
  const [url, setUrl] = useState<string | null>(defaultUrl);
  const [{ id: urlId }, setSearchParams] = useQueryStates(searchParamsParsers);
  const [id, setId] = useState<string | null>(urlId);

  // Sync local ID state with URL search params
  useEffect(() => {
    setId(urlId);
  }, [urlId]);

  // Helper function to update both local state and URL
  const updateId: React.Dispatch<React.SetStateAction<string | null>> = async (
    newId,
  ) => {
    const value = typeof newId === "function" ? newId(id) : newId;
    setId(value);
    await setSearchParams({ id: value });
  };

  return (
    <CheckerContext.Provider
      value={{
        values,
        setValues,
        failures,
        setFailures,
        id,
        setId: updateId,
        url,
        setUrl,
      }}
    >
      {children}
    </CheckerContext.Provider>
  );
}

export function useCheckerContext() {
  const context = useContext(CheckerContext);
  if (!context) {
    throw new Error("useCheckerContext must be used within a CheckerProvider");
  }
  return context;
}

export function Form({
  defaultMethod = "GET",
  defaultUrl = "",
}: {
  defaultMethod?: string;
  defaultUrl?: string;
}) {
  const { setValues, setFailures, setId, setUrl } = useCheckerContext();
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.target as HTMLFormElement);
    const url = formData.get("url") as string;
    const method = formData.get("method") as string;

    // Validate URL
    try {
      new URL(url);
    } catch {
      // Invalid URL, could add error handling here
      toast.error("Invalid URL");
      return;
    }

    // Reset values and ID
    setValues([]);
    setFailures([]);
    setId(null); // This will also clear the URL param
    setUrl(url);

    startTransition(async () => {
      async function fetchAndReadStream() {
        let toastId: string | number | undefined;
        let resultId: string | null = null;
        let successCount = 0;
        try {
          toastId = toast.loading("Loading data from regions...", {
            duration: Number.POSITIVE_INFINITY,
            closeButton: false,
          });

          const abortController = new AbortController();
          const timeoutId = setTimeout(() => abortController.abort(), 10_000);

          const response = await fetch("/play/checker/api", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ url, method }),
            signal: abortController.signal,
          });

          if (!response.ok) {
            try {
              const json = await response.json();
              toast.error(json.error, {
                id: toastId,
                className: "text-destructive!",
              });
              return;
            } catch {
              toast.error("Failed to fetch data", {
                id: toastId,
                description: "Please try again.",
                className: "text-destructive!",
              });
              return;
            }
          }

          clearTimeout(timeoutId);

          const reader = response?.body?.getReader();
          if (!reader) {
            toast.error("Failed to read response", {
              id: toastId,
              description: "Please try again.",
              className: "text-destructive!",
            });
            return;
          }

          const decoder = new TextDecoder();
          let done = false;
          let buffer = "";

          while (!done) {
            const { value, done: streamDone } = await reader.read();
            done = streamDone;
            buffer += value
              ? decoder.decode(value, { stream: true })
              : decoder.decode();
            const { lines, rest } = splitStreamLines(buffer, done);
            buffer = rest;
            if (lines.length > 0) {
              const results: Values[] = [];
              const failed: CheckerFailure[] = [];

              for (const item of lines) {
                const line = parseCheckerLine(item);
                if (!line) continue;
                if (line.type === "id") {
                  setId(line.id);
                  resultId = line.id;
                } else if (line.type === "success") {
                  results.push(line.value);
                } else {
                  failed.push(line.value);
                }
              }

              if (failed.length > 0) {
                setFailures((prev) => [...prev, ...failed]);
              }

              if (results.length > 0) {
                successCount += results.length;
                setValues((prev) => [...prev, ...results]);
                toast.loading(
                  `Checking ${regionFormatter(
                    results[0].region,
                    "long",
                  )} (${latencyFormatter(results[0].latency)})`,
                  {
                    id: toastId,
                  },
                );
              }
            }
          }

          if (successCount === 0) {
            toast.error("No region could reach the target", {
              id: toastId,
              description: "It may be down or blocking our requests.",
              className: "text-destructive!",
            });
          } else {
            toast.success("Data is available!", {
              id: toastId,
              description: "Learn about the response details.",
              ...(resultId
                ? {
                    action: {
                      label: "Details",
                      onClick: () => router.push(`/play/checker/${resultId}`),
                    },
                  }
                : {}),
              duration: 4000,
            });
          }
        } catch (error) {
          console.error("Error fetching data:", error);
          if (error instanceof Error && error.name === "AbortError") {
            toast.error("Request timeout", {
              id: toastId,
              description:
                "The request took too long and was aborted after 10 seconds.",
              className: "text-destructive!",
            });
          } else {
            toast.error("Something went wrong", {
              id: toastId,
              description: "Please try again.",
              className: "text-destructive!",
            });
          }
        }
      }

      await fetchAndReadStream();
    });
  }

  return (
    <ToolForm onSubmit={handleSubmit}>
      <Grid cols={{ base: "3", sm: "4", md: "5" }} gap="2">
        <GridItem span="1">
          <ToolSelect
            name="method"
            defaultValue={defaultMethod}
            options={METHODS}
          />
        </GridItem>
        <GridItem span={{ base: "2", md: "3" }}>
          <ToolInput
            name="url"
            placeholder="https://openstatus.dev"
            defaultValue={defaultUrl}
            required
          />
        </GridItem>
        <GridItem span={{ base: "3", sm: "1" }}>
          <ToolButton
            type="submit"
            variant="default"
            stretch
            fill
            disabled={isPending}
          >
            {isPending ? "Submitting..." : "Submit"}
          </ToolButton>
        </GridItem>
      </Grid>
    </ToolForm>
  );
}

export function ResultTable() {
  const { values, failures } = useCheckerContext();
  return (
    <ToolTable>
      <ToolTableHeader>
        <ToolTableRow>
          <ToolTableHead width="icon" />
          <ToolTableHead width="icon" />
          <ToolTableHead>Region</ToolTableHead>
          <ToolTableHead align="right">Latency</ToolTableHead>
        </ToolTableRow>
      </ToolTableHeader>
      <ToolTableBody>
        {values.length === 0 && failures.length === 0 ? (
          <ToolTableRow>
            <ToolTableCell>
              <ToolProviderIcon provider="globe" muted />
            </ToolTableCell>
            <ToolTableCell>
              <ToolStatusSquare tone="muted" />
            </ToolTableCell>
            <ToolTableCell blank />
            <ToolTableCell blank />
          </ToolTableRow>
        ) : (
          values.map((value) => {
            const regionConfig = regionDict[value.region as Region];
            return (
              <ToolTableRow key={value.region}>
                <ToolTableCell>
                  <ToolProviderIcon provider={regionConfig.provider} />
                </ToolTableCell>
                <ToolTableCell>
                  <ToolStatusSquare
                    tone={
                      STATUS_CODES[
                        value.status.toString()[0] as keyof typeof STATUS_CODES
                      ]
                    }
                  />
                </ToolTableCell>
                <ToolTableCell>
                  {regionConfig.flag} {regionConfig.code}{" "}
                  <Text tone="muted">{regionConfig.location}</Text>
                </ToolTableCell>
                <ToolTableCell align="right">
                  {Intl.NumberFormat("en-US", {
                    maximumFractionDigits: 0,
                  }).format(value.latency)}
                  ms
                </ToolTableCell>
              </ToolTableRow>
            );
          })
        )}
        {failures.map((failure) => (
          <FailedRow key={failure.region} failure={failure} />
        ))}
      </ToolTableBody>
      <ToolTableCaption>
        Results of your check ({values.length + failures.length} /{" "}
        {AVAILABLE_REGIONS.length} regions
        {failures.length > 0 ? `, ${failures.length} failed` : ""})
      </ToolTableCaption>
    </ToolTable>
  );
}

function FailedRow({ failure }: { failure: CheckerFailure }) {
  const regionConfig = regionDict[failure.region as Region];
  return (
    <ToolTableRow>
      <ToolTableCell>
        <ToolProviderIcon provider={regionConfig.provider} />
      </ToolTableCell>
      <ToolTableCell>
        <ToolStatusSquare tone="muted" />
      </ToolTableCell>
      <ToolTableCell>
        {regionConfig.flag} {regionConfig.code}{" "}
        <Text tone="muted">{regionConfig.location}</Text>
      </ToolTableCell>
      <ToolTableCell align="right">
        <Text tone="destructive">Failed</Text>
        <Text as="div" tone="muted" size="xs">
          {failure.message}
        </Text>
      </ToolTableCell>
    </ToolTableRow>
  );
}

const METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH"];

const STATUS_CODES = {
  "1": "muted",
  "2": "success",
  "3": "info",
  "4": "warning",
  "5": "destructive",
} satisfies Record<string, ToolTone>;

export function ResponseStatus() {
  return (
    <Stack direction="row" gap="2">
      {Object.entries(STATUS_CODES).map(([code, tone]) => (
        <ToolLegendChip key={code} tone={tone}>
          {code}xx
        </ToolLegendChip>
      ))}
    </Stack>
  );
}

export function DetailsButtonLink() {
  const { values, id } = useCheckerContext();

  // Only show button if we have all regions and an ID
  if (!id || values.length === 0) {
    return null;
  }
  return (
    <ToolButtonLink href={`/play/checker/${id}`} grow>
      Response details
    </ToolButtonLink>
  );
}

// Below 3× the regions are "even"; above it one region is the story.
const SPREAD_RATIO = 3;

export function MonitorCta() {
  const { values, url } = useCheckerContext();

  if (!url || values.length === 0) return null;

  const sorted = [...values].sort((a, b) => a.latency - b.latency);
  const fastest = sorted[0];
  const slowest = sorted[sorted.length - 1];
  const uneven =
    sorted.length > 1 &&
    fastest.latency > 0 &&
    slowest.latency / fastest.latency >= SPREAD_RATIO;

  const params = new URLSearchParams({ url, ref: "checker" });

  return (
    <ToolCta spaced>
      <ToolCtaBody>
        <ToolCtaTitle>
          {uneven
            ? `${regionFormatter(slowest.region, "long")} answers in ${latencyFormatter(
                slowest.latency,
              )}, ${regionFormatter(fastest.region, "long")} in ${latencyFormatter(
                fastest.latency,
              )}.`
            : sorted.length > 1
              ? "Response times look even across regions."
              : "Only one region responded."}
        </ToolCtaTitle>
        <ToolNote flush>
          {uneven
            ? "One sample is a snapshot. Monitor this URL from all regions and get alerted when a region degrades. Free."
            : sorted.length > 1
              ? "Keep it that way: monitor this URL on a schedule and get alerted when it slows down or fails. Free."
              : "Monitor this URL on a schedule to see whether the other regions reach it and get alerted when it fails. Free."}
        </ToolNote>
      </ToolCtaBody>
      <ToolCtaAction>
        <ToolButtonLink
          href={`${APP_URL}/monitors/create?${params.toString()}`}
          fill
        >
          Monitor this URL
        </ToolButtonLink>
      </ToolCtaAction>
    </ToolCta>
  );
}

export function ExportToCSVButton() {
  const { values } = useCheckerContext();

  if (values.length === 0) {
    return null;
  }

  return (
    <ToolButton variant="outline" grow onClick={() => handleExportCSV(values)}>
      Export to CSV
    </ToolButton>
  );
}
