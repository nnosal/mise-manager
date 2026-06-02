import { LocalStorage } from "@raycast/api";
import { dirname } from "node:path";
import { runDoctor, listTasks } from "./mise";
import type { MiseTask } from "./types";

export const CONFIG_FILES_STORAGE_KEY = "add-task:extra-config-files";

export async function getActiveConfigFiles(): Promise<string[]> {
  try {
    const doctor = await runDoctor();
    return (doctor.config_files ?? []).filter(
      (f) => typeof f === "string" && f.endsWith(".toml"),
    );
  } catch {
    return [];
  }
}

export async function loadExtraFiles(): Promise<string[]> {
  const raw = await LocalStorage.getItem<string>(CONFIG_FILES_STORAGE_KEY);
  if (!raw) return [];
  try { return JSON.parse(raw) as string[]; } catch { return []; }
}

export async function saveExtraFiles(files: string[]): Promise<void> {
  await LocalStorage.setItem(CONFIG_FILES_STORAGE_KEY, JSON.stringify(files));
}

export async function listAllTasks(): Promise<MiseTask[]> {
  const [activeFiles, extraFiles] = await Promise.all([
    getActiveConfigFiles(),
    loadExtraFiles(),
  ]);

  const dirs = Array.from(
    new Set([...activeFiles, ...extraFiles].map((f) => dirname(f)))
  );

  const results = await Promise.all(
    dirs.map((dir) => listTasks(dir).catch(() => [] as MiseTask[]))
  );

  const seen = new Set<string>();
  const merged: MiseTask[] = [];
  for (const tasks of results) {
    for (const task of tasks) {
      const key = `${task.name}::${task.source ?? ""}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(task);
      }
    }
  }
  return merged;
}
