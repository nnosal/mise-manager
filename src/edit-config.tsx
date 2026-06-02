import { Action, ActionPanel, Icon, List, showToast, Toast } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { basename } from "node:path";
import { existsSync } from "node:fs";
import { getActiveConfigFiles, loadExtraFiles } from "./tools/config-files";
import { ManageConfigFilesForm } from "./components/ManageConfigFilesForm";
import { formatMiseError } from "./tools/mise";

async function loadConfigFiles(): Promise<{ path: string; active: boolean }[]> {
  const [activeFiles, customFiles] = await Promise.all([
    getActiveConfigFiles(),
    loadExtraFiles(),
  ]);

  const activeSet = new Set(activeFiles);
  return Array.from(new Set([...activeFiles, ...customFiles]))
    .filter((p) => typeof p === "string" && p.length > 0)
    .map((path) => ({ path, active: activeSet.has(path) }));
}

export default function EditConfigCommand() {
  const { data, isLoading, error, revalidate } = usePromise(loadConfigFiles);
  const files = data ?? [];
  const activeFiles = files.filter((f) => f.active).map((f) => f.path);
  const customFiles = files.filter((f) => !f.active).map((f) => f.path);

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Filter config files">
      {error && (
        <List.EmptyView
          icon={Icon.ExclamationMark}
          title="Failed to load config files"
          description={formatMiseError(error)}
        />
      )}
      {!error && !isLoading && files.length === 0 && (
        <List.EmptyView
          icon={Icon.Document}
          title="No config files found"
          description="mise couldn't detect any config files in the current environment."
          actions={
            <ActionPanel>
              <Action.Push
                title="Manage Config Files"
                icon={Icon.Folder}
                shortcut={{ modifiers: ["cmd", "shift"], key: "o" }}
                target={<ManageConfigFilesForm activeFiles={[]} initialCustomFiles={[]} />}
                onPop={revalidate}
              />
            </ActionPanel>
          }
        />
      )}
      {files.map(({ path, active }) => (
        <ConfigFileItem
          key={path}
          path={path}
          active={active}
          activeFiles={activeFiles}
          customFiles={customFiles}
          onManagePop={revalidate}
        />
      ))}
    </List>
  );
}

function ConfigFileItem({
  path,
  active,
  activeFiles,
  customFiles,
  onManagePop,
}: {
  path: string;
  active: boolean;
  activeFiles: string[];
  customFiles: string[];
  onManagePop: () => void;
}) {
  const exists = existsSync(path);

  return (
    <List.Item
      title={basename(path)}
      subtitle={path}
      icon={exists ? Icon.Document : Icon.ExclamationMark}
      accessories={[{ tag: active ? "active" : "custom" }]}
      actions={
        <ActionPanel>
          {exists ? (
            <Action.Open title="Open in Editor" icon={Icon.Pencil} target={path} />
          ) : (
            <Action
              title="File Not Found"
              icon={Icon.ExclamationMark}
              onAction={() =>
                showToast({ style: Toast.Style.Failure, title: "File not found", message: path })
              }
            />
          )}
          <Action.Push
            title="Manage Config Files"
            icon={Icon.Folder}
            shortcut={{ modifiers: ["cmd", "shift"], key: "o" }}
            target={<ManageConfigFilesForm activeFiles={activeFiles} initialCustomFiles={customFiles} />}
            onPop={onManagePop}
          />
          <Action.CopyToClipboard title="Copy Path" content={path} shortcut={{ modifiers: ["cmd"], key: "." }} />
          <Action.ShowInFinder title="Show in Finder" path={path} shortcut={{ modifiers: ["cmd", "shift"], key: "f" }} />
        </ActionPanel>
      }
    />
  );
}
