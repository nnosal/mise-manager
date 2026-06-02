import { Action, ActionPanel, Form, Icon, Toast, showToast, popToRoot } from "@raycast/api";
import { useState } from "react";
import { formatMiseError, runMise } from "./tools/mise";

interface AddTaskValues {
  name: string;
  run: string;
  description: string;
  alias: string;
  depends: string;
  dependsPost: string;
  dir: string;
  shell: string;
  sources: string;
  outputs: string;
  runWindows: string;
  waitFor: string;
  isFile: boolean;
  isHidden: boolean;
  isGlobal: boolean;
  isQuiet: boolean;
  isSilent: boolean;
  isRaw: boolean;
}

export default function AddTaskCommand() {
  const [nameError, setNameError] = useState<string | undefined>();
  const [runError, setRunError] = useState<string | undefined>();

  async function handleSubmit(values: AddTaskValues) {
    const name = values.name.trim();
    const run = values.run.trim();

    if (!name) {
      setNameError("Task name is required");
      return;
    }
    if (!run && !values.isFile) {
      setRunError("Command to run is required");
      return;
    }

    const args = ["tasks", "add"];

    if (values.description.trim()) {
      args.push("--description", values.description.trim());
    }
    if (values.alias.trim()) {
      for (const alias of values.alias.split(",").map((a) => a.trim()).filter(Boolean)) {
        args.push("--alias", alias);
      }
    }
    if (values.depends.trim()) {
      for (const dep of values.depends.split(",").map((d) => d.trim()).filter(Boolean)) {
        args.push("--depends", dep);
      }
    }
    if (values.dependsPost.trim()) {
      for (const dep of values.dependsPost.split(",").map((d) => d.trim()).filter(Boolean)) {
        args.push("--depends-post", dep);
      }
    }
    if (values.waitFor.trim()) {
      for (const w of values.waitFor.split(",").map((w) => w.trim()).filter(Boolean)) {
        args.push("--wait-for", w);
      }
    }
    if (values.dir.trim()) {
      args.push("--dir", values.dir.trim());
    }
    if (values.shell.trim()) {
      args.push("--shell", values.shell.trim());
    }
    if (values.sources.trim()) {
      for (const src of values.sources.split(",").map((s) => s.trim()).filter(Boolean)) {
        args.push("--sources", src);
      }
    }
    if (values.outputs.trim()) {
      for (const out of values.outputs.split(",").map((o) => o.trim()).filter(Boolean)) {
        args.push("--outputs", out);
      }
    }
    if (values.runWindows.trim()) {
      args.push("--run-windows", values.runWindows.trim());
    }
    if (values.isFile) args.push("--file");
    if (values.isHidden) args.push("--hide");
    if (values.isGlobal) args.push("--global");
    if (values.isQuiet) args.push("--quiet");
    if (values.isSilent) args.push("--silent");
    if (values.isRaw) args.push("--raw");

    // Task name
    args.push(name);

    // Run command (after --)
    if (run) {
      args.push("--");
      // Split by space respecting quoted strings
      const runParts = run.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [run];
      args.push(...runParts);
    }

    const toast = await showToast({ style: Toast.Style.Animated, title: `Creating task "${name}"...` });
    try {
      await runMise(args);
      toast.style = Toast.Style.Success;
      toast.title = `Task "${name}" created`;
      toast.message = run ? `Command: ${run}` : undefined;
      await popToRoot();
    } catch (error) {
      toast.style = Toast.Style.Failure;
      toast.title = `Failed to create task "${name}"`;
      toast.message = formatMiseError(error);
    }
  }

  return (
    <Form
      navigationTitle="Add Task"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Task" icon={Icon.Plus} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      {/* Required */}
      <Form.TextField
        id="name"
        title="Task Name"
        placeholder="e.g. pre-commit, build, test"
        error={nameError}
        onChange={() => setNameError(undefined)}
        info="The name of the task to add to mise.toml"
      />
      <Form.TextField
        id="run"
        title="Command"
        placeholder="e.g. echo pre-commit"
        error={runError}
        onChange={() => setRunError(undefined)}
        info="The command to run. Not required if --file is enabled."
      />

      <Form.Separator />

      {/* Common options */}
      <Form.TextField
        id="description"
        title="Description"
        placeholder="Short description of the task"
      />
      <Form.TextField
        id="alias"
        title="Aliases"
        placeholder="alias1, alias2"
        info="Comma-separated list of other names for this task (--alias)"
      />
      <Form.TextField
        id="depends"
        title="Depends On"
        placeholder="test, lint"
        info="Comma-separated list of tasks that must run before this one (--depends)"
      />
      <Form.TextField
        id="dependsPost"
        title="Depends Post"
        placeholder="notify, cleanup"
        info="Comma-separated tasks to run after this task completes (--depends-post)"
      />
      <Form.TextField
        id="waitFor"
        title="Wait For"
        placeholder="deploy, build"
        info="Comma-separated tasks to wait for if they are already running (--wait-for)"
      />

      <Form.Separator />

      {/* Execution options */}
      <Form.TextField
        id="dir"
        title="Working Directory"
        placeholder="e.g. ./packages/app"
        info="Run the task in a specific directory (--dir)"
      />
      <Form.TextField
        id="shell"
        title="Shell"
        placeholder="e.g. bash, zsh, pwsh"
        info="Run the task in a specific shell (--shell)"
      />
      <Form.TextField
        id="runWindows"
        title="Command (Windows)"
        placeholder="e.g. .\\build.ps1"
        info="Alternative command to run on Windows (--run-windows)"
      />

      <Form.Separator />

      {/* File/glob options */}
      <Form.TextField
        id="sources"
        title="Sources (globs)"
        placeholder="src/**/*.ts, *.toml"
        info="Comma-separated glob patterns of input files — task is skipped if sources are unchanged (--sources)"
      />
      <Form.TextField
        id="outputs"
        title="Outputs (globs)"
        placeholder="dist/**/*.js"
        info="Comma-separated glob patterns of output files — task is skipped if outputs are newer than sources (--outputs)"
      />

      <Form.Separator />

      {/* Flags */}
      <Form.Checkbox
        id="isFile"
        title="File Task"
        label="Create as a file task instead of a toml task (--file)"
        defaultValue={false}
      />
      <Form.Checkbox
        id="isGlobal"
        title="Global"
        label="Add to global mise config instead of local (--global)"
        defaultValue={false}
      />
      <Form.Checkbox
        id="isHidden"
        title="Hidden"
        label="Hide from 'mise tasks' list and completions (--hide)"
        defaultValue={false}
      />
      <Form.Checkbox
        id="isQuiet"
        title="Quiet"
        label="Do not print the command before running (--quiet)"
        defaultValue={false}
      />
      <Form.Checkbox
        id="isSilent"
        title="Silent"
        label="Do not print the command or its output (--silent)"
        defaultValue={false}
      />
      <Form.Checkbox
        id="isRaw"
        title="Raw"
        label="Directly connect stdin/stdout/stderr (--raw)"
        defaultValue={false}
      />
    </Form>
  );
}
