import {
  Action,
  ActionPanel,
  Form,
  Icon,
  Toast,
  showToast,
  popToRoot,
} from "@raycast/api";
import { useEffect, useState } from "react";
import { formatMiseError, runMise, listTasks } from "./tools/mise";
import { getActiveConfigFiles, loadExtraFiles, listAllTasks } from "./tools/config-files";
import { ManageConfigFilesForm } from "./components/ManageConfigFilesForm";
import type { MiseTask } from "./tools/types";
import { homedir } from "node:os";
import { join, dirname, basename } from "node:path";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";

function defaultFileTaskDir(configFilePath: string): string {
  const dir = dirname(configFilePath);
  if (basename(dir) === "mise" || basename(dir) === ".mise") {
    return join(dir, "tasks");
  }
  return join(dir, ".mise", "tasks");
}

function sanitizeShebang(lang: string): string {
  const map: Record<string, string> = {
    bash: "#!/usr/bin/env bash",
    sh: "#!/bin/sh",
    zsh: "#!/usr/bin/env zsh",
    python: "#!/usr/bin/env python3",
    node: "#!/usr/bin/env node",
    ruby: "#!/usr/bin/env ruby",
    fish: "#!/usr/bin/env fish",
    pwsh: "#!/usr/bin/env pwsh",
  };
  return map[lang] ?? `#!/usr/bin/env ${lang}`;
}

function tomlQuote(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

// Build #MISE + #USAGE header lines for file tasks
function buildMiseHeaders(values: Record<string, string | string[] | boolean>): string {
  const lines: string[] = [];

  const description = String(values.description ?? "").trim();
  if (description) lines.push(`#MISE description="${tomlQuote(description)}"`);

  const aliases = (String(values.alias ?? "")).split(",").map((x) => x.trim()).filter(Boolean);
  if (aliases.length === 1) lines.push(`#MISE alias="${aliases[0]}"`);
  else if (aliases.length > 1) lines.push(`#MISE alias=[${aliases.map((a) => `"${a}"`).join(", ")}]`);

  const depends = (values.depends as string[] ?? []);
  if (depends.length > 0) lines.push(`#MISE depends=[${depends.map((d) => `"${d}"`).join(", ")}]`);

  const dependsPost = (values.dependsPost as string[] ?? []);
  if (dependsPost.length > 0) lines.push(`#MISE depends_post=[${dependsPost.map((d) => `"${d}"`).join(", ")}]`);

  const tools = String(values.tools ?? "").trim();
  if (tools) lines.push(`#MISE tools={${tools}}`);

  const dir = String(values.dir ?? "").trim();
  if (dir) lines.push(`#MISE dir="${tomlQuote(dir)}"`);

  const sources = String(values.sources ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (sources.length > 0) lines.push(`#MISE sources=[${sources.map((s) => `"${s}"`).join(", ")}]`);

  const outputs = String(values.outputs ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (outputs.length > 0) lines.push(`#MISE outputs=[${outputs.map((o) => `"${o}"`).join(", ")}]`);

  // #USAGE lines — one per line of the usage spec
  const usage = String(values.usage ?? "").trim();
  if (usage) {
    for (const line of usage.split("\n").map((l) => l.trim()).filter(Boolean)) {
      lines.push(`#USAGE ${line}`);
    }
  }

  return lines.length > 0 ? lines.join("\n") + "\n" : "";
}

// ─── component ──────────────────────────────────────────────────────────────

export default function AddTaskCommand() {
  const [configFiles, setConfigFiles] = useState<string[]>([]);
  const [extraFiles, setExtraFiles] = useState<string[]>([]);
  const [tasks, setTasks] = useState<MiseTask[]>([]);
  const [loading, setLoading] = useState(true);

  const [taskType, setTaskType] = useState<"toml" | "file">("toml");
  const [selectedConfig, setSelectedConfig] = useState<string>("");
  const [fileTaskDir, setFileTaskDir] = useState<string>("");
  const [shell, setShell] = useState<string>("bash");
  const [shebang, setShebang] = useState<string>(sanitizeShebang("bash"));

  const [nameError, setNameError] = useState<string | undefined>();
  const [runError, setRunError] = useState<string | undefined>();

  useEffect(() => {
    (async () => {
      const [active, extra, taskList] = await Promise.all([
        getActiveConfigFiles(),
        loadExtraFiles(),
        listAllTasks().catch(() => [] as MiseTask[]),
      ]);
      setConfigFiles(active);
      setExtraFiles(extra);
      setTasks(taskList);
      const all = Array.from(new Set([...active, ...extra]));
      if (all.length > 0) {
        setSelectedConfig(all[0]);
        setFileTaskDir(defaultFileTaskDir(all[0]));
      }
      setLoading(false);
    })();
  }, []);

  const allConfigFiles = Array.from(new Set([...configFiles, ...extraFiles]));

  async function handleManageConfigPop() {
    const updated = await loadExtraFiles();
    setExtraFiles(updated);
    const all = Array.from(new Set([...configFiles, ...updated]));
    if (!all.includes(selectedConfig)) {
      const fallback = all[0] ?? "";
      setSelectedConfig(fallback);
      if (fallback) setFileTaskDir(defaultFileTaskDir(fallback));
    }
  }

  async function handleSubmit(values: Record<string, string | string[] | boolean>) {
    const name = String(values.name ?? "").trim();
    const run = String(values.run ?? "").trim();
    const isFile = taskType === "file";

    if (!name) { setNameError("Task name is required"); return; }
    if (!run) { setRunError(isFile ? "Script body is required" : "Command is required"); return; }

    const toast = await showToast({ style: Toast.Style.Animated, title: `Creating task "${name}"…` });

    try {
      if (isFile) {
        // ── File task: write script with #MISE headers ───────────────────
        const dir = fileTaskDir || defaultFileTaskDir(
          selectedConfig || join(homedir(), ".config", "mise", "config.toml"),
        );
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

        const shebangLine = String(values.shebang ?? shebang).trim() || sanitizeShebang(String(values.shellLang ?? shell));
        const headers = buildMiseHeaders(values);
        const body = `${shebangLine}\n${headers}\n${run}\n`;
        const filePath = join(dir, name);
        writeFileSync(filePath, body, { mode: 0o755 });

        toast.style = Toast.Style.Success;
        toast.title = `File task "${name}" created`;
        toast.message = filePath;

      } else {
        // ── TOML task: mise tasks add CLI + append tools if needed ───────
        const args = ["tasks", "add"];
        if (selectedConfig) args.push("-C", dirname(selectedConfig));

        const description = String(values.description ?? "").trim();
        if (description) args.push("--description", description);

        for (const a of String(values.alias ?? "").split(",").map((x) => x.trim()).filter(Boolean))
          args.push("--alias", a);

        const usage = String(values.usage ?? "").trim();
        if (usage) args.push("--usage", usage);

        for (const d of (values.depends as string[] ?? []))
          args.push("--depends", d);
        for (const d of (values.dependsPost as string[] ?? []))
          args.push("--depends-post", d);
        for (const w of (values.waitFor as string[] ?? []))
          args.push("--wait-for", w);

        const dir = String(values.dir ?? "").trim();
        if (dir) args.push("--dir", dir);

        const shellVal = String(values.shell ?? "").trim();
        if (shellVal) args.push("--shell", shellVal);

        const runWindows = String(values.runWindows ?? "").trim();
        if (runWindows) args.push("--run-windows", runWindows);

        for (const s of String(values.sources ?? "").split(",").map((x) => x.trim()).filter(Boolean))
          args.push("--sources", s);
        for (const o of String(values.outputs ?? "").split(",").map((x) => x.trim()).filter(Boolean))
          args.push("--outputs", o);

        if (values.isGlobal) args.push("--global");
        if (values.isHidden) args.push("--hide");
        if (values.isQuiet) args.push("--quiet");
        if (values.isSilent) args.push("--silent");
        if (values.isRaw) args.push("--raw");

        args.push(name, "--", ...run.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [run]);
        await runMise(args);

        // Append [tasks.name.tools] section directly to TOML if specified
        const tools = String(values.tools ?? "").trim();
        if (tools) {
          const configFile = selectedConfig || join(homedir(), ".config", "mise", "config.toml");
          const existing = existsSync(configFile) ? readFileSync(configFile, "utf-8") : "";
          const toolLines = tools.split(",").map((t) => t.trim()).filter(Boolean).join("\n");
          writeFileSync(configFile, existing + `\n[tasks.${name}.tools]\n${toolLines}\n`);
        }

        toast.style = Toast.Style.Success;
        toast.title = `Task "${name}" added to ${basename(selectedConfig || "mise.toml")}`;
      }

      await popToRoot();
    } catch (error) {
      toast.style = Toast.Style.Failure;
      toast.title = `Failed to create task "${name}"`;
      toast.message = formatMiseError(error);
    }
  }

  return (
    <Form
      isLoading={loading}
      navigationTitle="Add Task"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Task" icon={Icon.Plus} onSubmit={handleSubmit} />
          {selectedConfig && (
            <Action.Open
              title="Open Config in Editor"
              icon={Icon.Pencil}
              target={selectedConfig}
              shortcut={{ modifiers: ["cmd"], key: "e" }}
            />
          )}
          <Action.Push
            title="Manage Config Files"
            icon={Icon.Folder}
            shortcut={{ modifiers: ["cmd", "shift"], key: "o" }}
            target={<ManageConfigFilesForm activeFiles={configFiles} initialCustomFiles={extraFiles} />}
            onPop={handleManageConfigPop}
          />
        </ActionPanel>
      }
    >
      {/* Target config file */}
      <Form.Dropdown
        id="targetConfig"
        title="Target Config File"
        info="Task will be written to this file. Press ⌘⇧O to manage config files."
        value={selectedConfig}
        onChange={(val) => {
          setSelectedConfig(val);
          setFileTaskDir(defaultFileTaskDir(val));
        }}
      >
        {configFiles.length > 0 && (
          <Form.Dropdown.Section title="Active (detected by mise)">
            {configFiles.map((f) => (
              <Form.Dropdown.Item key={f} value={f} title={f} icon={Icon.Document} />
            ))}
          </Form.Dropdown.Section>
        )}
        {extraFiles.length > 0 && (
          <Form.Dropdown.Section title="Custom (added manually)">
            {extraFiles.map((f) => (
              <Form.Dropdown.Item key={f} value={f} title={f} icon={Icon.Document} />
            ))}
          </Form.Dropdown.Section>
        )}
        {allConfigFiles.length === 0 && (
          <Form.Dropdown.Item value="" title="No config found — press ⌘⇧O to add one" />
        )}
      </Form.Dropdown>

      {/* Task type */}
      <Form.Dropdown
        id="taskType"
        title="Task Type"
        info="TOML: inline in mise.toml. File: standalone executable script in tasks/"
        value={taskType}
        onChange={(v) => setTaskType(v as "toml" | "file")}
      >
        <Form.Dropdown.Item value="toml" title="TOML task (inline in config)" icon={Icon.Document} />
        <Form.Dropdown.Item value="file" title="File task (standalone script)" icon={Icon.Terminal} />
      </Form.Dropdown>

      {taskType === "file" && (
        <Form.TextField
          id="fileTaskDir"
          title="Script Directory"
          value={fileTaskDir}
          onChange={setFileTaskDir}
          info="Directory where the script file will be created"
          placeholder={join(homedir(), ".mise", "tasks")}
        />
      )}

      <Form.Separator />

      {/* Identity */}
      <Form.TextField
        id="name"
        title="Task Name"
        placeholder="e.g. pre-commit, build, test"
        error={nameError}
        onChange={() => setNameError(undefined)}
        info="Name used to run the task: mise run <name>"
      />
      <Form.TextField
        id="description"
        title="Description"
        placeholder="Short description"
      />
      <Form.TextField
        id="alias"
        title="Aliases"
        placeholder="alias1, alias2"
        info="Comma-separated aliases"
      />

      <Form.Separator />

      {/* Command / Script */}
      {taskType === "file" ? (
        <>
          <Form.Dropdown
            id="shellLang"
            title="Shell / Language"
            value={shell}
            onChange={(v) => {
              setShell(v);
              setShebang(sanitizeShebang(v));
            }}
            info="Sets the shebang line of the script file"
          >
            {[
              { value: "bash", title: "bash" },
              { value: "sh", title: "sh" },
              { value: "zsh", title: "zsh" },
              { value: "fish", title: "fish" },
              { value: "python", title: "python3" },
              { value: "node", title: "node" },
              { value: "ruby", title: "ruby" },
              { value: "pwsh", title: "PowerShell (pwsh)" },
            ].map((o) => (
              <Form.Dropdown.Item key={o.value} value={o.value} title={o.title} />
            ))}
          </Form.Dropdown>
          <Form.TextField
            id="shebang"
            title="Shebang"
            value={shebang}
            onChange={setShebang}
            info="Editable shebang line prepended to the script"
          />
        </>
      ) : (
        <Form.TextField
          id="shell"
          title="Shell"
          placeholder="e.g. bash, zsh, pwsh"
          info="Run the task in a specific shell (--shell)"
        />
      )}

      <Form.TextArea
        id="run"
        title={taskType === "file" ? "Script Body" : "Command"}
        placeholder={taskType === "file" ? "echo \"Hello world\"\nnpm run build" : "echo pre-commit"}
        error={runError}
        onChange={() => setRunError(undefined)}
        info={
          taskType === "file"
            ? `Script body. Shebang "${shebang}" and #MISE headers are prepended automatically.`
            : "Command to run. Multi-line: each line becomes a step."
        }
        enableMarkdown={false}
      />

      {taskType === "toml" && (
        <Form.TextField
          id="runWindows"
          title="Command (Windows)"
          placeholder="e.g. .\\build.ps1"
          info="Alternative command on Windows (--run-windows)"
        />
      )}

      <Form.Separator />

      {/* Usage & Tools */}
      <Form.TextArea
        id="usage"
        title="Usage"
        placeholder={
          taskType === "file"
            ? `arg "<file>" help="File to process"\nflag "--verbose" help="Verbose output"`
            : `arg "<file>" help="File to process"`
        }
        info={
          taskType === "file"
            ? "Each line becomes a #USAGE directive in the script header"
            : "CLI argument spec (--usage). e.g: arg \"<file>\" help=\"...\""
        }
        enableMarkdown={false}
      />

      <Form.TextField
        id="tools"
        title="Tools"
        placeholder={`python = "3.12", node = "20"`}
        info={
          taskType === "file"
            ? "Comma-separated TOML pairs → #MISE tools={...} header"
            : "Comma-separated TOML pairs → [tasks.name.tools] section"
        }
      />

      <Form.Separator />

      {/* Dependencies */}
      <Form.TagPicker id="depends" title="Depends On" info="Tasks that must run before this one" placeholder="Pick tasks…">
        {tasks.map((t) => (
          <Form.TagPicker.Item key={t.name} value={t.name} title={t.name} icon={Icon.Terminal} />
        ))}
      </Form.TagPicker>

      <Form.TagPicker id="dependsPost" title="Depends Post" info="Tasks that run after this one completes" placeholder="Pick tasks…">
        {tasks.map((t) => (
          <Form.TagPicker.Item key={t.name} value={t.name} title={t.name} icon={Icon.Terminal} />
        ))}
      </Form.TagPicker>

      <Form.TagPicker id="waitFor" title="Wait For" info="Tasks to wait for if already running" placeholder="Pick tasks…">
        {tasks.map((t) => (
          <Form.TagPicker.Item key={t.name} value={t.name} title={t.name} icon={Icon.Terminal} />
        ))}
      </Form.TagPicker>

      <Form.Separator />

      {/* Execution context */}
      <Form.TextField
        id="dir"
        title="Working Directory"
        placeholder="e.g. {{cwd}} or ./packages/app"
        info={taskType === "file" ? "#MISE dir=... header" : "Run the task in a specific directory (--dir)"}
      />
      <Form.TextField
        id="sources"
        title="Sources (globs)"
        placeholder="src/**/*.ts, *.toml"
        info={taskType === "file" ? "#MISE sources=[...] header — skip if unchanged" : "Input globs — task skipped if unchanged (--sources)"}
      />
      <Form.TextField
        id="outputs"
        title="Outputs (globs)"
        placeholder="dist/**/*.js"
        info={taskType === "file" ? "#MISE outputs=[...] header" : "Output globs (--outputs)"}
      />

      <Form.Separator />

      {/* Flags */}
      <Form.Checkbox id="isGlobal" title="Global" label="Add to global config (--global)" defaultValue={false} />
      <Form.Checkbox id="isHidden" title="Hidden" label="Hide from task list (--hide)" defaultValue={false} />
      <Form.Checkbox id="isQuiet" title="Quiet" label="Don't print command before running (--quiet)" defaultValue={false} />
      <Form.Checkbox id="isSilent" title="Silent" label="Don't print command or output (--silent)" defaultValue={false} />
      {taskType === "toml" && (
        <Form.Checkbox id="isRaw" title="Raw" label="Connect stdin/stdout/stderr directly (--raw)" defaultValue={false} />
      )}
    </Form>
  );
}
