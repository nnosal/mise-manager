import { Action, ActionPanel, Form, Icon, Toast, showToast, useNavigation } from "@raycast/api";
import { useState } from "react";
import { saveExtraFiles } from "../tools/config-files";

export function ManageConfigFilesForm({
  activeFiles,
  initialCustomFiles,
}: {
  activeFiles: string[];
  initialCustomFiles: string[];
}) {
  const { pop } = useNavigation();
  const [customFiles, setCustomFiles] = useState<string[]>(initialCustomFiles);
  const [pickerFiles, setPickerFiles] = useState<string[]>([]);

  async function handlePickerChange(files: string[]) {
    setPickerFiles([]);
    if (files.length === 0) return;
    const path = files[0];
    if (!path.endsWith(".toml")) {
      await showToast({ style: Toast.Style.Failure, title: "Please select a .toml file" });
      return;
    }
    if ([...activeFiles, ...customFiles].includes(path)) {
      await showToast({ style: Toast.Style.Failure, title: "Already in list" });
      return;
    }
    const updated = [...customFiles, path];
    setCustomFiles(updated);
    await saveExtraFiles(updated);
    await showToast({ style: Toast.Style.Success, title: "Added", message: path });
  }

  async function handleTagChange(remaining: string[]) {
    setCustomFiles(remaining);
    await saveExtraFiles(remaining);
  }

  return (
    <Form
      navigationTitle="Config Files"
      actions={
        <ActionPanel>
          <Action title="Done" icon={Icon.Check} onAction={pop} />
        </ActionPanel>
      }
    >
      {activeFiles.length > 0 && (
        <Form.Description
          title="Active (detected by mise)"
          text={activeFiles.join("\n")}
        />
      )}

      <Form.FilePicker
        id="newFile"
        title="Add File"
        value={pickerFiles}
        onChange={handlePickerChange}
        allowMultipleSelection={false}
        canChooseDirectories={false}
        info="Select a .toml config file to add it to the list."
      />

      {customFiles.length > 0 && (
        <Form.TagPicker
          id="customFiles"
          title="Custom Files"
          value={customFiles}
          onChange={handleTagChange}
          info="Click × on a tag to remove it from the list."
        >
          {customFiles.map((f) => (
            <Form.TagPicker.Item key={f} value={f} title={f} icon={Icon.Document} />
          ))}
        </Form.TagPicker>
      )}
    </Form>
  );
}
