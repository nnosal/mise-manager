import {
  Action,
  ActionPanel,
  Icon,
  List,
  Color,
  Form,
  closeMainWindow,
} from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { runAppleScript } from "@raycast/utils";
import { useState } from "react";
import { basename, dirname } from "node:path";
import { homedir } from "node:os";
import { formatMiseError, getTaskRunCommand, MiseTask } from "./tools/mise";
import { listAllTasks, getActiveConfigFiles, loadExtraFiles } from "./tools/config-files";
import { ManageConfigFilesForm } from "./components/ManageConfigFilesForm";

// ─── terminal ────────────────────────────────────────────────────────────────

async function runInTerminal(command: string, cwd: string) {
  await closeMainWindow();
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  await runAppleScript(
    `tell application "Terminal"
      activate
      set thePath to "${esc(cwd)}"
      set theCmd to "${esc(command)}"
      do script "cd " & quoted form of thePath & " && " & theCmd
    end tell`,
  );
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function groupKey(task: MiseTask): string {
  if (!task.source) return "";
  // TOML tasks (including those with a cached remote file): group by the config file itself
  if (task.source.endsWith(".toml")) return task.source;
  // Real file tasks: source IS the script — group by its directory
  return dirname(task.source);
}

function groupBySource(tasks: MiseTask[]): Map<string, MiseTask[]> {
  const map = new Map<string, MiseTask[]>();
  for (const task of tasks) {
    const key = groupKey(task);
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(task);
  }
  return map;
}

function sectionTitle(key: string): string {
  return key ? basename(key) : "Unknown";
}

function sectionSubtitle(key: string): string {
  if (!key) return "";
  return dirname(key).replace(homedir(), "~");
}

// ─── level 3 : run form ───────────────────────────────────────────────────────

function RunTaskForm({ task }: { task: MiseTask }) {
  const defaultCwd = task.source ? dirname(task.source) : homedir();
  const [cwdSelection, setCwdSelection] = useState<string[]>([defaultCwd]);

  async function handleSubmit(values: { args: string; cwd: string[] }) {
    const args = values.args.trim();
    const cwd = values.cwd?.[0] ?? defaultCwd;
    const command = args ? `mise run ${task.name} -- ${args}` : `mise run ${task.name}`;
    await runInTerminal(command, cwd);
  }

  return (
    <Form
      navigationTitle={`Run: ${task.name}`}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Run in Terminal" icon={Icon.Terminal} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      {task.description ? (
        <Form.Description title={task.name} text={task.description} />
      ) : (
        <Form.Description title="Task" text={task.name} />
      )}
      <Form.TextField
        id="args"
        title="Arguments"
        placeholder="arg1 arg2 --flag"
        info="Optional arguments passed after -- to the task"
      />
      <Form.FilePicker
        id="cwd"
        title="Working Directory"
        value={cwdSelection}
        onChange={setCwdSelection}
        allowMultipleSelection={false}
        canChooseDirectories={true}
        canChooseFiles={false}
        info="Directory to run the task from (default: config file directory)"
      />
    </Form>
  );
}

// ─── level 2 : task list ──────────────────────────────────────────────────────

function TaskListView({ tasks, sourceLabel }: { tasks: MiseTask[]; sourceLabel: string }) {
  return (
    <List navigationTitle={sourceLabel} searchBarPlaceholder="Filter tasks" isShowingDetail>
      {tasks.map((task) => (
        <TaskItem key={task.name} task={task} />
      ))}
    </List>
  );
}

function TaskItem({ task }: { task: MiseTask }) {
  const runCommand = getTaskRunCommand(task.name);
  const isFileTask = task.file != null;
  const editTarget = isFileTask ? task.file! : task.source;

  const namespace = task.name.includes(":") ? task.name.split(":")[0] : null;
  const shortName = namespace ? task.name.slice(namespace.length + 1) : task.name;

  const accessories = (() => {
    const tags = [];
    if (isFileTask) tags.push({ tag: { value: "file", color: Color.Blue } });
    if (task.global) {
      tags.push({ tag: { value: "global", color: Color.Yellow } });
    } else if (task.source) {
      const project = basename(dirname(task.source));
      if (project && project !== ".") tags.push({ tag: { value: project } });
    }
    if (task.aliases?.length) tags.push({ tag: task.aliases[0] });
    return tags;
  })();

  return (
    <List.Item
      title={shortName}
      subtitle={namespace ? namespace + ":" : undefined}
      icon={{ source: isFileTask ? Icon.Terminal : Icon.Document, tintColor: task.global ? Color.Yellow : undefined }}
      accessories={accessories}
      detail={
        <List.Item.Detail
          metadata={
            <List.Item.Detail.Metadata>
              <List.Item.Detail.Metadata.Label title="Name" text={task.name} icon={Icon.Terminal} />
              {task.description ? (
                <List.Item.Detail.Metadata.Label title="Description" text={task.description} />
              ) : null}
              <List.Item.Detail.Metadata.Separator />
              <List.Item.Detail.Metadata.Label
                title="Type"
                text={isFileTask ? "File task" : "TOML task"}
                icon={isFileTask ? Icon.Terminal : Icon.Document}
              />
              {task.source ? (
                <List.Item.Detail.Metadata.Link title="Config" target={`file://${task.source}`} text={task.source} />
              ) : null}
              {isFileTask && task.file ? (
                <List.Item.Detail.Metadata.Link title="Script" target={`file://${task.file}`} text={task.file} />
              ) : null}
              {task.run?.length ? (
                <List.Item.Detail.Metadata.Label title="Run" text={task.run.join("\n")} />
              ) : null}
              {task.dir ? (
                <List.Item.Detail.Metadata.Label title="Directory" text={task.dir} icon={Icon.Folder} />
              ) : null}
              {task.shell ? (
                <List.Item.Detail.Metadata.Label title="Shell" text={task.shell} />
              ) : null}
              {task.aliases?.length ? (
                <>
                  <List.Item.Detail.Metadata.Separator />
                  <List.Item.Detail.Metadata.TagList title="Aliases">
                    {task.aliases.map((a) => (
                      <List.Item.Detail.Metadata.TagList.Item key={a} text={a} />
                    ))}
                  </List.Item.Detail.Metadata.TagList>
                </>
              ) : null}
              {task.depends?.length ? (
                <List.Item.Detail.Metadata.TagList title="Depends On">
                  {task.depends.map((d) => (
                    <List.Item.Detail.Metadata.TagList.Item key={d} text={d} />
                  ))}
                </List.Item.Detail.Metadata.TagList>
              ) : null}
              {task.dependsPost?.length ? (
                <List.Item.Detail.Metadata.TagList title="Depends Post">
                  {task.dependsPost.map((d) => (
                    <List.Item.Detail.Metadata.TagList.Item key={d} text={d} />
                  ))}
                </List.Item.Detail.Metadata.TagList>
              ) : null}
              <List.Item.Detail.Metadata.Separator />
              {task.global ? (
                <List.Item.Detail.Metadata.Label title="Scope" text="Global" icon={{ source: Icon.Globe, tintColor: Color.Yellow }} />
              ) : null}
              {task.quiet ? <List.Item.Detail.Metadata.Label title="Quiet" text="Yes" /> : null}
              {task.silent ? <List.Item.Detail.Metadata.Label title="Silent" text="Yes" /> : null}
            </List.Item.Detail.Metadata>
          }
        />
      }
      actions={
        <ActionPanel>
          <Action.Push
            title="Run in Terminal"
            icon={Icon.Terminal}
            target={<RunTaskForm task={task} />}
          />
          <Action.CopyToClipboard
            title="Copy Run Command"
            content={runCommand}
            shortcut={{ modifiers: ["cmd"], key: "c" }}
          />
          <Action.Paste
            title="Paste Run Command"
            content={runCommand}
            shortcut={{ modifiers: ["cmd"], key: "v" }}
          />
          {editTarget ? (
            <Action.Open
              title={isFileTask ? "Edit Script" : "Edit Config"}
              icon={Icon.Pencil}
              target={editTarget}
              shortcut={{ modifiers: ["cmd"], key: "e" }}
            />
          ) : null}
          {editTarget ? (
            <Action.ShowInFinder
              title="Open Folder"
              path={dirname(editTarget)}
              shortcut={{ modifiers: ["cmd", "shift"], key: "f" }}
            />
          ) : null}
        </ActionPanel>
      }
    />
  );
}

// ─── level 1 : config source list ────────────────────────────────────────────

export default function RunTaskCommand() {
  const { data, isLoading, error, revalidate } = usePromise(listAllTasks, []);
  const { data: activeFiles = [] } = usePromise(getActiveConfigFiles, []);
  const { data: customFiles = [] } = usePromise(loadExtraFiles, []);
  const tasks = (data ?? []).filter((t) => !t.hide);
  const grouped = groupBySource(tasks);

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Filter config files" throttle>
      {error ? (
        <List.EmptyView
          icon={Icon.ExclamationMark}
          title="Failed to load tasks"
          description={formatMiseError(error)}
          actions={<ActionPanel><Action title="Retry" onAction={revalidate} /></ActionPanel>}
        />
      ) : null}
      {!error && !isLoading && grouped.size === 0 ? (
        <List.EmptyView
          icon={Icon.Checkmark}
          title="No tasks found"
          description="Add tasks to your mise.toml to see them here."
          actions={<ActionPanel><Action title="Refresh" onAction={revalidate} /></ActionPanel>}
        />
      ) : null}
      {Array.from(grouped.entries()).map(([source, sourceTasks]) => {
        const hasFileTasks = sourceTasks.some((t) => t.file != null);
        const count = sourceTasks.length;
        return (
          <List.Item
            key={source || "__unknown__"}
            title={sectionTitle(source)}
            subtitle={sectionSubtitle(source)}
            icon={hasFileTasks ? Icon.Terminal : Icon.Document}
            accessories={[{ text: `${count} task${count > 1 ? "s" : ""}` }]}
            actions={
              <ActionPanel>
                <Action.Push
                  title="Select"
                  icon={Icon.ChevronRight}
                  target={<TaskListView tasks={sourceTasks} sourceLabel={sectionTitle(source)} />}
                />
                {source.endsWith(".toml") ? (
                  <Action.Open
                    title="Edit Config File"
                    icon={Icon.Pencil}
                    target={source}
                    shortcut={{ modifiers: ["cmd"], key: "e" }}
                  />
                ) : (
                  <Action.ShowInFinder
                    title="Open Tasks Folder"
                    path={source}
                    shortcut={{ modifiers: ["cmd"], key: "e" }}
                  />
                )}
                <Action.Push
                  title="Manage Config Files"
                  icon={Icon.Folder}
                  shortcut={{ modifiers: ["cmd", "shift"], key: "o" }}
                  target={<ManageConfigFilesForm activeFiles={activeFiles} initialCustomFiles={customFiles} />}
                  onPop={revalidate}
                />
                <Action title="Refresh" icon={Icon.ArrowClockwise} onAction={revalidate} shortcut={{ modifiers: ["cmd"], key: "r" }} />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
