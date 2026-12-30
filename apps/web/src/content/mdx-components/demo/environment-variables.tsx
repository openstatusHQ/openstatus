import { demo } from "@/data/demo-data";

import {
  Cell,
  CellDescription,
  CellHeader,
  CellKey,
  CellKeyValues,
  CellSubheader,
  CellTitle,
  CellValue,
  toneClass,
} from "./cell";

/** Colours each `{{KEY}}` in a monitor field. */
function Template({ children }: { children: string }) {
  return children.split(/(\{\{\w+\}\})/).map((part, i) =>
    part.startsWith("{{") ? (
      <span key={i} className={toneClass.info}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** The stored values, the monitor that references them, and the request a check sends. */
export function EnvironmentVariablesDemo() {
  const { environment, monitor } = demo;
  const [authorization] = monitor.headers;
  return (
    <Cell>
      <CellHeader>
        <CellTitle>Environment Variables</CellTitle>
        <CellDescription>
          {environment.variables.length} variables
        </CellDescription>
      </CellHeader>
      <CellKeyValues>
        {environment.variables.map((v) => (
          <div key={v.key} className="contents">
            <CellKey className={toneClass.info}>{v.key}</CellKey>
            <CellValue>{v.value}</CellValue>
          </div>
        ))}
      </CellKeyValues>
      <CellSubheader>Monitor</CellSubheader>
      <CellKeyValues>
        <CellKey>url</CellKey>
        <CellValue>
          <Template>{environment.url}</Template>
        </CellValue>
        <CellKey>{authorization.key}</CellKey>
        <CellValue>
          <Template>{environment.authorization}</Template>
        </CellValue>
      </CellKeyValues>
      <CellSubheader>Request sent</CellSubheader>
      <CellKeyValues>
        <CellKey>url</CellKey>
        <CellValue>{monitor.url}</CellValue>
        <CellKey>{authorization.key}</CellKey>
        <CellValue>{authorization.value}</CellValue>
      </CellKeyValues>
    </Cell>
  );
}
