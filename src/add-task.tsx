import {
  Action,
  ActionPanel,
  Form,
  Icon,
  Toast,
  showToast,
  popToRoot,
  LocalStorage,
  useNavigation,
} from "@raycast/api";
import { useEffect, useState } from "react";
import { formatMiseError, runMise, listTasks, runDoctor } from "./tools/mise";
import type { MiseTask } from "./tools/types";
import { homedir } from "node:os";
import { join, dirname, basename } from "node:path";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const STORAGE_KEY = "add-task:extra-config-files";

// ─── helpers ─────────────────────────────────────────────────────────────────

async function getActiveConfigFiles(): Promise<string[]> {
  try {
    const doctor = await runDoctor();
    return (doctor.config_files ?? []).filter(
      (f) => typeof f === "string" && f.endsWith(".toml"),
    );
  } catch {
    return [];
  }
}

async function loadExtraFiles(): Promise<string[]> {
  const raw = await LocalStorage.getItem<string>(STORAGE_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as string[];
  } catch {
    return [];
  }
}

async function saveExtraFiles(files: string[]): Promise<void> {
  await LocalStorage.setItem(STORAGE_KEY, JSON.stringify(files));
}

// mise file-task directories: prefer .mise/tasks/, fallback to mise/tasks/
function defaultFileTaskDir(configFilePath: string): string {
  const dir = dirname(configFilePath);
  const dotMise = join(dir, ".mise", "tasks");
  if (existsSync(dotMise)) return dotMise;
  return join(dir, "mise", "tasks");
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

// ─── component ───────────────────────────────────────────────────────────────

export default function AddTaskCommand() {
  const { pop } = useNavigation();

  // ── state ──
  const [configFiles, setConfigFiles] = useState<string[]>([]);
  const [extraFiles, setExtraFiles] = useState<string[]>([]);
  const [tasks, setTasks] = useState<MiseTask[]>([]);
  const [loading, setLoading] = useState(true);

  const [taskType, setTaskType] = useState<"toml" | "file">("toml");
  const [selectedConfig, setSelectedConfig] = useState<string>("");
  const [fileTaskDir, setFileTaskDir] = useState<string>("");
  const [shell, setShell] = useState<string>("bash");

  // validation
  const [nameError, setNameError] = useState<string | undefined>();
  const [runError, setRunError] = useState<string | undefined>();

  // ── load data ──
  useEffect(() => {
    (async () => {
      const [active, extra, taskList] = await Promise.all([
        getActiveConfigFiles(),
        loadExtraFiles(),
        listTasks().catch(() => [] as MiseTask[]),
      ]);

      const all = Array.from(new Set([...active, ...extra]));
      setConfigFiles(active);
      setExtraFiles(extra);
      setTasks(taskList);

      if (all.length > 0) {
        setSelectedConfig(all[0]);
        setFileTaskDir(defaultFileTaskDir(all[0]));
      }
      setLoading(false);
    })();
  }, []);

  const allConfigFiles = Array.from(new Set([...configFiles, ...extraFiles]));

  // ── add extra file ──
  async function handleAddFile(path: string) {
    if (!path.endsWith(".toml")) {
      await showToast({ style: Toast.Style.Failure, title: "Select a .toml file" });
      return;
    }
    if (allConfigFiles.includes(path)) return;
    const updated = [...extraFiles, path];
    setExtraFiles(updated);
    await saveExtraFiles(updated);
    setSelectedConfig(path);
    setFileTaskDir(defaultFileTaskDir(path));
  }

  // ── remove extra file ──
  async function handleRemoveFile(path: string) {
    if (configFiles.includes(path)) {
      await showToast({ style: Toast.Style.Failure, title: "Cannot remove active config file" });
      return;
    }
    const updated = extraFiles.filter((f) => f !== path);
    setExtraFiles(updated);
    await saveExtraFiles(updated);
    if (selectedConfig === path) {
      const fallback = allConfigFiles.find((f) => f !== path) ?? "";
      setSelectedConfig(fallback);
      if (fallback) setFileTaskDir(defaultFileTaskDir(fallback));
    }
  }

  // ── submit ──
  async function handleSubmit(values: Record<string, string | string[] | boolean>) {
    const name = String(values.name ?? "").trim();
    const run = String(values.run ?? "").trim();
    const isFile = taskType === "file";

    if (!name) { setNameError("Task name is required"); return; }
    if (!run && !isFile) { setRunError("Command is required for TOML tasks"); return; }
    if (!run && isFile) { setRunError("Script body is required for file tasks"); return; }

    const toast = await showToast({ style: Toast.Style.Animated, title: `Creating task "${name}"…` });

    try {
      if (isFile) {
        // ── File task ──────────────────────────────────────────────────────
        const dir = fileTaskDir || defaultFileTaskDir(selectedConfig || join(homedir(), ".config", "mise", "config.toml"));
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

        const shebang = sanitizeShebang(shell);
        const body = `${shebang}\n\n${run}\n`;
        const filePath = join(dir, name);
        writeFileSync(filePath, body, { mode: 0o755 });

        // apply metadata via mise tasks add --file
        const args = ["tasks", "add", "--file"];
        const configDir = dirname(selectedConfig || join(homedir(), ".config", "mise", "config.toml"));
        args.push("-C", configDir);

        const description = String(values.description ?? "").trim();
        if (description) args.push("--description", description);

        const aliases = (values.alias as string ?? "").split(",").map((a) => a.trim()).filter(Boolean);
        for (const a of aliases) args.push("--alias", a);

        args.push(name);
        await runMise(args).catch(() => null); // best-effort

        toast.style = Toast.Style.Success;
        toast.title = `File task "${name}" created`;
        toast.message = filePath;
      } else {
        // ── TOML task ──────────────────────────────────────────────────────
        const args = ["tasks", "add"];

        // target directory from selected config
        if (selectedConfig) {
          args.push("-C", dirname(selectedConfig));
        }

        const description = String(values.description ?? "").trim();
        if (description) args.push("--description", description);

        const aliases = (values.alias as string ?? "").split(",").map((a) => a.trim()).filter(Boolean);
        for (const a of aliases) args.push("--alias", a);

        const depends = values.depends as string[] ?? [];
        for (const d of depends) args.push("--depends", d);

        const dependsPost = values.dependsPost as string[] ?? [];
        for (const d of dependsPost) args.push("--depends-post", d);

        const waitFor = values.waitFor as string[] ?? [];
        for (const w of waitFor) args.push("--wait-for", w);

        const dir = String(values.dir ?? "").trim();
        if (dir) args.push("--dir", dir);

        const shellVal = String(values.shell ?? "").trim();
        if (shellVal) args.push("--shell", shellVal);

        const runWindows = String(values.runWindows ?? "").trim();
        if (runWindows) args.push("--run-windows", runWindows);

        const sources = (values.sources as string ?? "").split(",").map((s) => s.trim()).filter(Boolean);
        for (const s of sources) args.push("--sources", s);

        const outputs = (values.outputs as string ?? "").split(",").map((o) => o.trim()).filter(Boolean);
        for (const o of outputs) args.push("--outputs", o);

        if (values.isGlobal) args.push("--global");
        if (values.isHidden) args.push("--hide");
        if (values.isQuiet) args.push("--quiet");
        if (values.isSilent) args.push("--silent");
        if (values.isRaw) args.push("--raw");

        args.push(name, "--", ...run.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [run]);

        await runMise(args);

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

  // ── render ──
  return (
    <Form
      isLoading={loading}
      navigationTitle="Add Task"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Task" icon={Icon.Plus} onSubmit={handleSubmit} />
          <Action.PickFile
            title="Add Config File to List"
            icon={Icon.Folder}
            extensions={["toml"]}
            onPick={handleAddFile}
          />
          {extraFiles.includes(selectedConfig) && (
            <Action
              title="Remove Selected Config from List"
              icon={Icon.Trash}
              style={Action.Style.Destructive}
              onAction={() => handleRemoveFile(selectedConfig)}
            />
          )}
        </ActionPanel>
      }
    >
      {/* ── Target config file ── */}
      <Form.Dropdown
        id="targetConfig"
        title="Target Config File"
        info="Task will be written to this file. Use ⌘⏎ to add a new file to the list."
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
          <Form.Dropdown.Item value="" title="No config file found — add one with ⌘⏎" />
        )}
      </Form.Dropdown>

      {/* ── Task type ── */}
      <Form.Dropdown
        id="taskType"
        title="Task Type"
        info="TOML: inline in mise.toml. File: standalone script in mise-tasks/ or .mise/tasks/"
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
          info="Directory where the script file will be created. Defaults to .mise/tasks/ next to the selected config."
          placeholder={join(homedir(), ".mise", "tasks")}
        />
      )}

      <Form.Separator />

      {/* ── Identity ── */}
      <Form.TextField
        id="name"
        title="Task Name"
        placeholder="e.g. pre-commit, build, test"
        error={nameError}
        onChange={() => setNameError(undefined)}
        info="Name of the task (e.g. mise run <name>)"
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
        info="Comma-separated aliases (--alias)"
      />

      <Form.Separator />

      {/* ── Command ── */}
      {taskType === "file" ? (
        <Form.Dropdown
          id="shellLang"
          title="Shell / Language"
          value={shell}
          onChange={(v) => setShell(v)}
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
        placeholder={
          taskType === "file"
            ? "echo \"Hello world\"\nnpm run build"
            : "echo pre-commit"
        }
        error={runError}
        onChange={() => setRunError(undefined)}
        info={
          taskType === "file"
            ? `Multi-line script. Shebang (#!/usr/bin/env ${shell}) added automatically.`
            : "Command to run. Multi-line supported — each line becomes a step."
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

      {/* ── Dependencies ── */}
      <Form.TagPicker
        id="depends"
        title="Depends On"
        info="Tasks that must run before this one (--depends)"
        placeholder="Pick tasks…"
      >
        {tasks.map((t) => (
          <Form.TagPicker.Item key={t.name} value={t.name} title={t.name} icon={Icon.Terminal} />
        ))}
      </Form.TagPicker>

      <Form.TagPicker
        id="dependsPost"
        title="Depends Post"
        info="Tasks that run after this one completes (--depends-post)"
        placeholder="Pick tasks…"
      >
        {tasks.map((t) => (
          <Form.TagPicker.Item key={t.name} value={t.name} title={t.name} icon={Icon.Terminal} />
        ))}
      </Form.TagPicker>

      <Form.TagPicker
        id="waitFor"
        title="Wait For"
        info="Tasks to wait for if already running (--wait-for)"
        placeholder="Pick tasks…"
      >
        {tasks.map((t) => (
          <Form.TagPicker.Item key={t.name} value={t.name} title={t.name} icon={Icon.Terminal} />
        ))}
      </Form.TagPicker>

      <Form.Separator />

      {/* ── Execution ── */}
      <Form.TextField
        id="dir"
        title="Working Directory"
        placeholder="e.g. ./packages/app"
        info="Run the task in a specific directory (--dir)"
      />

      {/* ── File/glob options (TOML only) ── */}
      {taskType === "toml" && (
        <>
          <Form.TextField
            id="sources"
            title="Sources (globs)"
            placeholder="src/**/*.ts, *.toml"
            info="Input file globs — task skipped if unchanged (--sources)"
          />
          <Form.TextField
            id="outputs"
            title="Outputs (globs)"
            placeholder="dist/**/*.js"
            info="Output file globs — task skipped if newer than sources (--outputs)"
          />
        </>
      )}

      <Form.Separator />

      {/* ── Flags ── */}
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
