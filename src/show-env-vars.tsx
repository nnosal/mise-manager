import { Action, ActionPanel, Icon, List, Toast, showToast } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useState, useMemo } from "react";
import { listEnvVars, formatMiseError } from "./tools/mise";

export default function ShowEnvVarsCommand() {
  const { data, isLoading, error, revalidate } = usePromise(listEnvVars, []);
  const [searchText, setSearchText] = useState("");

  const envVars = useMemo(() => {
    if (!data) return [];
    const entries = Object.entries(data).sort(([a], [b]) => a.localeCompare(b));
    if (!searchText.trim()) return entries;
    const q = searchText.toLowerCase();
    return entries.filter(([key, value]) => key.toLowerCase().includes(q) || value.toLowerCase().includes(q));
  }, [data, searchText]);

  return (
    <List
      isLoading={isLoading}
      searchBarPlaceholder="Filter env vars by name or value"
      onSearchTextChange={setSearchText}
      throttle
      isShowingDetail={envVars.length > 0}
    >
      {error ? (
        <List.EmptyView
          icon={Icon.ExclamationMark}
          title="Unable to load environment variables"
          description={formatMiseError(error)}
          actions={
            <ActionPanel>
              <Action title="Retry" onAction={() => revalidate()} />
            </ActionPanel>
          }
        />
      ) : null}
      {!error && envVars.length === 0 && !isLoading ? (
        <List.EmptyView
          icon={Icon.Terminal}
          title="No environment variables found"
          description="mise is not exporting any environment variables in the current context."
          actions={
            <ActionPanel>
              <Action title="Refresh" onAction={() => revalidate()} />
            </ActionPanel>
          }
        />
      ) : null}
      {envVars.map(([key, value]) => (
        <List.Item
          key={key}
          title={key}
          subtitle={value.length > 60 ? value.slice(0, 60) + "…" : value}
          icon={Icon.Terminal}
          detail={
            <List.Item.Detail
              metadata={
                <List.Item.Detail.Metadata>
                  <List.Item.Detail.Metadata.Label title="Variable" text={key} />
                  <List.Item.Detail.Metadata.Separator />
                  <List.Item.Detail.Metadata.Label title="Value" text={value} />
                </List.Item.Detail.Metadata>
              }
            />
          }
          actions={
            <ActionPanel>
              <Action.CopyToClipboard
                title="Copy Value"
                content={value}
                shortcut={{ modifiers: ["cmd"], key: "c" }}
              />
              <Action.CopyToClipboard
                title="Copy as export Statement"
                content={`export ${key}="${value}"`}
                shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
              />
              <Action.CopyToClipboard
                title="Copy KEY=VALUE"
                content={`${key}=${value}`}
              />
              <Action
                title="Refresh"
                icon={Icon.ArrowClockwise}
                shortcut={{ modifiers: ["cmd"], key: "r" }}
                onAction={async () => {
                  await showToast({ style: Toast.Style.Animated, title: "Refreshing..." });
                  revalidate();
                }}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
