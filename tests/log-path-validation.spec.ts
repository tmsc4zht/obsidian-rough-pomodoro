import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { expect, test } from "@playwright/test";
import {
  createBreakLog,
  createWorkLog,
  isSafeLogPath,
  normalizeLogFolder,
  normalizePomodoroState,
  type BreakSession,
  type PomodoroLog,
  type PomodoroState,
  type WorkSession,
} from "../pomodoro";

interface PluginInstance {
  state: PomodoroState;
  onload(): Promise<void>;
  append(log: PomodoroLog): Promise<void>;
  updateSetting(key: string, value: string): string | number | null;
  t(key: string): string;
}

interface PluginConstructor {
  new (app: unknown, manifest: unknown): PluginInstance;
}

interface MainJsHarness {
  plugin: PluginInstance;
  createdFolders: string[];
  createdFiles: Map<string, string>;
  modifiedFiles: Map<string, string>;
  notices: string[];
  savedStates: unknown[];
}

const createMainJsHarness = (savedData: unknown): MainJsHarness => {
  const createdFolders: string[] = [];
  const createdFiles = new Map<string, string>();
  const modifiedFiles = new Map<string, string>();
  const notices: string[] = [];
  const savedStates: unknown[] = [];

  class MockTFolder {
    path: string;
    constructor(path: string) {
      this.path = path;
    }
  }

  class MockTFile {
    path: string;
    constructor(path: string) {
      this.path = path;
    }
  }

  class MockNotice {
    constructor(message: string) {
      notices.push(message);
    }
  }

  class MockPluginSettingTab {
    app: unknown;
    plugin: unknown;
    constructor(app: unknown, plugin: unknown) {
      this.app = app;
      this.plugin = plugin;
    }
  }

  class MockSetting {}

  const folders = new Map<string, MockTFolder>();
  const files = new Map<string, MockTFile>();

  const mockVault = {
    getAbstractFileByPath(path: string): MockTFile | MockTFolder | null {
      return files.get(path) ?? folders.get(path) ?? null;
    },
    createFolder(path: string): Promise<void> {
      createdFolders.push(path);
      folders.set(path, new MockTFolder(path));
      return Promise.resolve();
    },
    create(path: string, content: string): Promise<MockTFile> {
      createdFiles.set(path, content);
      const file = new MockTFile(path);
      files.set(path, file);
      return Promise.resolve(file);
    },
    cachedRead(file: MockTFile): Promise<string> {
      return Promise.resolve(
        modifiedFiles.get(file.path) ?? createdFiles.get(file.path) ?? "",
      );
    },
    modify(file: MockTFile, content: string): Promise<void> {
      modifiedFiles.set(file.path, content);
      return Promise.resolve();
    },
  };

  class MockPlugin {
    app: unknown;
    constructor(app: unknown) {
      this.app = app;
    }
    loadData(): Promise<unknown> {
      return Promise.resolve(savedData);
    }
    saveData(data: unknown): Promise<void> {
      savedStates.push(structuredClone(data));
      return Promise.resolve();
    }
    addCommand(): void {}
    addSettingTab(): void {}
    addRibbonIcon(): {
      remove(): void;
      setAttribute(): void;
    } {
      return {
        remove() {},
        setAttribute() {},
      };
    }
    addStatusBarItem(): {
      remove(): void;
      addClass(): void;
      setAttribute(): void;
      addEventListener(): void;
      textContent: string;
    } {
      return {
        remove() {},
        addClass() {},
        setAttribute() {},
        addEventListener() {},
        textContent: "",
      };
    }
    registerInterval(): void {}
  }

  const mockObsidian = {
    App: class {},
    Notice: MockNotice,
    Plugin: MockPlugin,
    PluginSettingTab: MockPluginSettingTab,
    Setting: MockSetting,
    TFile: MockTFile,
    TFolder: MockTFolder,
    getLanguage: () => "en",
    moment: { locale: () => "en" },
    requireApiVersion: () => true,
  };

  const mainJsPath = resolve(process.cwd(), "main.js");
  const code = readFileSync(mainJsPath, "utf8");
  const moduleObj: { exports: { default?: PluginConstructor } } = { exports: {} };
  const mockRequire = (id: string): unknown => {
    if (id === "obsidian") return mockObsidian;
    throw new Error(`Unexpected require in main.js: ${id}`);
  };
  const mockWindow = {
    setInterval: () => 1,
    clearInterval: () => {},
    crypto: { randomUUID: () => "test-uuid-1234" },
  };

  const factory = vm.runInThisContext(
    `(function(module, exports, require, window) {\n${code}\n})`,
    { filename: mainJsPath },
  ) as (
    module: { exports: { default?: PluginConstructor } },
    exports: { default?: PluginConstructor },
    require: (id: string) => unknown,
    window: typeof mockWindow,
  ) => void;
  factory(moduleObj, moduleObj.exports, mockRequire, mockWindow);

  const PomodoroClass = moduleObj.exports.default;
  if (!PomodoroClass) {
    throw new Error("Failed to load default export from main.js");
  }

  const plugin = new PomodoroClass({ vault: mockVault }, {});
  return {
    plugin,
    createdFolders,
    createdFiles,
    modifiedFiles,
    notices,
    savedStates,
  };
};

test.describe("normalizeLogFolder", () => {
  test("accepts valid relative folders and vault root", () => {
    expect(normalizeLogFolder("")).toBe("");
    expect(normalizeLogFolder("   ")).toBe("");
    expect(normalizeLogFolder("Pomodoro")).toBe("Pomodoro");
    expect(normalizeLogFolder("Journal/Pomodoro")).toBe("Journal/Pomodoro");
    expect(normalizeLogFolder("Pomodoro/2026")).toBe("Pomodoro/2026");
    expect(normalizeLogFolder("Pomodoro/")).toBe("Pomodoro");
    expect(normalizeLogFolder("  Journal / Pomodoro  ")).toBe("Journal/Pomodoro");
    expect(normalizeLogFolder("Pomodoro\\2026")).toBe("Pomodoro/2026");
  });

  test("rejects control characters, drive letters, colons, hidden segments, dot segments, and whitespace-only segments", () => {
    const invalidFolders = [
      "C:/Users/Public/canary",
      "C:\\Users\\Public",
      "Pomodoro/a:b",
      ".obsidian/plugins",
      ".git/hooks",
      "Pomodoro/.obsidian",
      "Pomodoro/ .hidden",
      "Pomodoro/\u0000bad",
      "Pomodoro/\u001fbad",
      "Pomodoro/\u007fbad",
      "Pomodoro/line\nbreak",
      "Pomodoro/ . /logs",
      "Pomodoro/ .. /logs",
      "Pomodoro/./logs",
      "Pomodoro/../logs",
      ".",
      "..",
      "Pomodoro/   /logs",
    ];

    for (const folder of invalidFolders) {
      expect(
        normalizeLogFolder(folder),
        `expected ${JSON.stringify(folder)} to fail`,
      ).toBeNull();
    }
  });
});

test.describe("isSafeLogPath", () => {
  test("accepts canonical .md paths confined to logFolder", () => {
    expect(isSafeLogPath("Pomodoro/2026-12-19-rough-pomodoro-log.md", "Pomodoro")).toBe(
      true,
    );
    expect(isSafeLogPath("Pomodoro/2026/12/log.MD", "Pomodoro")).toBe(true);
    expect(isSafeLogPath("Journal/Pomodoro/2026-12-19.md", "Journal/Pomodoro")).toBe(
      true,
    );
    expect(isSafeLogPath("2026-12-19-rough-pomodoro-log.md", "")).toBe(true);
    expect(isSafeLogPath("Pomodoro/log.md", "Pomodoro/")).toBe(true);
  });

  test("rejects paths outside logFolder, non-md files, hidden files, drive letters, control characters, and non-canonical paths", () => {
    const invalidCases: Array<[string, string]> = [
      [".obsidian/plugins/rough-pomodoro/canary.txt", "Pomodoro"],
      [".obsidian/plugins/rough-pomodoro/canary.md", "Pomodoro"],
      ["outside-folder/canary.json", "Pomodoro"],
      ["outside-folder/canary.md", "Pomodoro"],
      ["Pomodoro2/canary.md", "Pomodoro"],
      ["Pomodoro.md", "Pomodoro"],
      ["2026-12-19.md", "Pomodoro"],
      ["Pomodoro/2026-12-19.md", ""],
      ["outside-folder/canary.md", ""],
      ["C:/Users/Public/canary.md", "Pomodoro"],
      ["C:/Users/Public/canary.md", ""],
      ["Pomodoro/canary.txt", "Pomodoro"],
      ["Pomodoro/canary.json", "Pomodoro"],
      ["Pomodoro/canary.md.txt", "Pomodoro"],
      ["Pomodoro/.md", "Pomodoro"],
      ["Pomodoro/.hidden.md", "Pomodoro"],
      ["Pomodoro/..hidden/log.md", "Pomodoro"],
      ["Pomodoro/\u0000log.md", "Pomodoro"],
      ["Pomodoro/\u007flog.md", "Pomodoro"],
      ["Pomodoro//log.md", "Pomodoro"],
      ["/Pomodoro/log.md", "Pomodoro"],
      ["Pomodoro\\log.md", "Pomodoro"],
      ["Pomodoro/ log.md", "Pomodoro"],
      ["Pomodoro/ . /log.md", "Pomodoro"],
      ["Pomodoro/   /log.md", "Pomodoro"],
      [".obsidian/log.md", ".obsidian"],
      ["C:/Users/Public/log.md", "C:/Users/Public"],
    ];

    for (const [path, folder] of invalidCases) {
      expect(
        isSafeLogPath(path, folder),
        `expected isSafeLogPath(${JSON.stringify(path)}, ${JSON.stringify(folder)}) to be false`,
      ).toBe(false);
    }
  });
});

test.describe("normalizePomodoroState", () => {
  test("drops unsafe pendingLogs while preserving valid logs for default, nested, and root folders", () => {
    const baseState = normalizePomodoroState({
      version: 1,
      settings: {
        logFolder: "Pomodoro",
        fileNameFormat: "YYYY-MM-DD-rough-pomodoro-log",
      },
    });
    const now = Date.UTC(2026, 11, 19, 12, 0, 0);
    const workSession: WorkSession = {
      id: "work-1",
      type: "work",
      phase: "focus",
      task: "Write tests",
      outcome: "",
      startedAt: now - 1500_000,
      plannedEndsAt: now,
      focusDurationMs: 1500_000,
    };
    const breakSession: BreakSession = {
      id: "break-1",
      type: "break",
      phase: "break",
      startedAt: now,
      endsAt: now + 300_000,
      breakDurationMs: 300_000,
    };

    const validWorkLog = createWorkLog(
      baseState,
      workSession,
      now,
      "completed",
      "",
      "stop",
    );
    const validBreakLog = createBreakLog(baseState, breakSession, now + 300_000);

    const normalized = normalizePomodoroState({
      version: 1,
      settings: {
        logFolder: "Pomodoro",
        fileNameFormat: "YYYY-MM-DD-rough-pomodoro-log",
      },
      pendingLogs: [
        validWorkLog,
        validBreakLog,
        {
          id: "canary-hidden",
          path: ".obsidian/plugins/rough-pomodoro/canary.txt",
          marker: "[Session:: canary-hidden]",
          markdown: "canary-hidden-config-write\n",
        },
        {
          id: "canary-outside",
          path: "outside-folder/canary.json",
          marker: "[Session:: canary-outside]",
          markdown: '{"canary":true}\n',
        },
        {
          id: "canary-drive",
          path: "C:/Users/Public/canary.md",
          marker: "[Session:: canary-drive]",
          markdown: "canary-drive-letter-write\n",
        },
      ],
    });

    expect(normalized.pendingLogs).toEqual([validWorkLog, validBreakLog]);

    const nestedState = normalizePomodoroState({
      settings: { logFolder: "Journal/Pomodoro" },
    });
    const nestedLog = createWorkLog(
      nestedState,
      workSession,
      now,
      "completed",
      "",
      "stop",
    );
    expect(
      normalizePomodoroState({
        settings: { logFolder: "Journal/Pomodoro" },
        pendingLogs: [nestedLog],
      }).pendingLogs,
    ).toEqual([nestedLog]);

    const rootState = normalizePomodoroState({
      settings: { logFolder: "" },
    });
    const rootLog = createWorkLog(rootState, workSession, now, "completed", "", "stop");
    expect(
      normalizePomodoroState({
        settings: { logFolder: "" },
        pendingLogs: [rootLog, validWorkLog],
      }).pendingLogs,
    ).toEqual([rootLog]);
  });

  test("falls back to default logFolder when persisted logFolder is unsafe", () => {
    const normalized = normalizePomodoroState({
      settings: { logFolder: ".obsidian/plugins" },
      pendingLogs: [
        {
          id: "hidden",
          path: ".obsidian/plugins/log.md",
          marker: "[Session:: hidden]",
          markdown: "bad\n",
        },
      ],
    });

    expect(normalized.settings.logFolder).toBe("Pomodoro");
    expect(normalized.pendingLogs).toEqual([]);
  });
});

test.describe("prebuilt main.js confinement", () => {
  test("drops crafted pendingLogs on onload, rejects unsafe logFolder settings, and confines direct append", async () => {
    const craftedData = {
      version: 1,
      settings: {
        logFolder: "Pomodoro",
        fileNameFormat: "YYYY-MM-DD-rough-pomodoro-log",
      },
      pendingLogs: [
        {
          id: "canary-hidden",
          path: ".obsidian/plugins/rough-pomodoro/canary.txt",
          marker: "[Session:: canary-hidden]",
          markdown: "canary-hidden-config-write\n",
        },
        {
          id: "canary-outside",
          path: "outside-folder/canary.json",
          marker: "[Session:: canary-outside]",
          markdown: '{"canary":true}\n',
        },
        {
          id: "canary-drive",
          path: "C:/Users/Public/canary.md",
          marker: "[Session:: canary-drive]",
          markdown: "canary-drive-letter-write\n",
        },
      ],
    };

    const harness = createMainJsHarness(craftedData);
    await harness.plugin.onload();

    expect(harness.plugin.state.pendingLogs).toEqual([]);
    expect(harness.createdFolders).toEqual([]);
    expect(harness.createdFiles.size).toBe(0);
    expect(harness.modifiedFiles.size).toBe(0);

    const driveSettingResult = harness.plugin.updateSetting(
      "logFolder",
      "C:/Users/Public/canary",
    );
    const hiddenSettingResult = harness.plugin.updateSetting(
      "logFolder",
      ".obsidian/plugins",
    );
    expect(driveSettingResult).toBeNull();
    expect(hiddenSettingResult).toBeNull();
    expect(harness.plugin.state.settings.logFolder).toBe("Pomodoro");

    const invalidLogFolderMessage = harness.plugin.t("invalidLogFolder");
    const unsafeDirectLogs: PomodoroLog[] = [
      {
        id: "direct-outside",
        path: "outside-folder/log.md",
        marker: "[Session:: direct-outside]",
        markdown: "outside\n",
      },
      {
        id: "direct-hidden",
        path: "Pomodoro/.obsidian/log.md",
        marker: "[Session:: direct-hidden]",
        markdown: "hidden\n",
      },
      {
        id: "direct-drive",
        path: "C:/Users/Public/canary.md",
        marker: "[Session:: direct-drive]",
        markdown: "drive\n",
      },
      {
        id: "direct-non-md",
        path: "Pomodoro/canary.txt",
        marker: "[Session:: direct-non-md]",
        markdown: "non-md\n",
      },
    ];

    for (const log of unsafeDirectLogs) {
      await expect(harness.plugin.append(log)).rejects.toThrow(invalidLogFolderMessage);
    }
    expect(harness.createdFolders).toEqual([]);
    expect(harness.createdFiles.size).toBe(0);

    const validLog: PomodoroLog = {
      id: "direct-valid",
      path: "Pomodoro/2026-12-19-rough-pomodoro-log.md",
      marker: "[Session:: direct-valid]",
      markdown: "- 🍅 Focus [Session:: direct-valid]\n",
    };
    await harness.plugin.append(validLog);
    expect(harness.createdFolders).toEqual(["Pomodoro"]);
    expect(harness.createdFiles.get(validLog.path)).toBe(validLog.markdown);
  });
});
