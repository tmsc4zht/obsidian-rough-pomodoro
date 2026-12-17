import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import {
  createBreakLog,
  createWorkLog,
  isSafeLogPath,
  normalizeLogFolder,
  normalizePomodoroState,
  type PomodoroLog,
  type PomodoroState,
} from "../pomodoro.ts";

void describe("normalizeLogFolder", () => {
  void it("accepts empty root, normal, and nested relative folders", () => {
    assert.equal(normalizeLogFolder(""), "");
    assert.equal(normalizeLogFolder("   "), "");
    assert.equal(normalizeLogFolder("Pomodoro"), "Pomodoro");
    assert.equal(normalizeLogFolder("  Pomodoro  "), "Pomodoro");
    assert.equal(normalizeLogFolder("Journal/Pomodoro"), "Journal/Pomodoro");
    assert.equal(normalizeLogFolder("Pomodoro/2026"), "Pomodoro/2026");
    assert.equal(normalizeLogFolder("Pomodoro\\2026\\"), "Pomodoro/2026");
    assert.equal(normalizeLogFolder("/Pomodoro/2026/"), "Pomodoro/2026");
    assert.equal(normalizeLogFolder("Daily Notes/v1.0"), "Daily Notes/v1.0");
  });

  void it("rejects drive letters, colons, hidden segments, control characters, and dot segments", () => {
    assert.equal(normalizeLogFolder("C:/Users/Public/canary"), null);
    assert.equal(normalizeLogFolder("C:\\Users\\Public\\canary"), null);
    assert.equal(normalizeLogFolder("Pomodoro/a:b"), null);
    assert.equal(normalizeLogFolder(".obsidian"), null);
    assert.equal(normalizeLogFolder(".obsidian/plugins"), null);
    assert.equal(normalizeLogFolder("Pomodoro/.git"), null);
    assert.equal(normalizeLogFolder("Pomodoro/ .hidden"), null);
    assert.equal(normalizeLogFolder("Pomodoro/\u0000bad"), null);
    assert.equal(normalizeLogFolder("Pomodoro/\x7fbad"), null);
    assert.equal(normalizeLogFolder("Pomodoro\n"), null);
    assert.equal(normalizeLogFolder("Pomodoro/ . /logs"), null);
    assert.equal(normalizeLogFolder("Pomodoro/./logs"), null);
    assert.equal(normalizeLogFolder("Pomodoro/../secret"), null);
    assert.equal(normalizeLogFolder("Pomodoro/ .. /secret"), null);
    assert.equal(normalizeLogFolder("."), null);
    assert.equal(normalizeLogFolder(".."), null);
    assert.equal(normalizeLogFolder("Pomodoro/   /logs"), null);
  });
});

void describe("isSafeLogPath", () => {
  void it("accepts Markdown files inside the configured logFolder", () => {
    assert.equal(
      isSafeLogPath("Pomodoro/2026-12-16-rough-pomodoro-log.md", "Pomodoro"),
      true,
    );
    assert.equal(isSafeLogPath("Pomodoro/2026-12-16.MD", "Pomodoro"), true);
    assert.equal(isSafeLogPath("Pomodoro/2026/2026-12-16.md", "Pomodoro"), true);
    assert.equal(
      isSafeLogPath("Journal/Pomodoro/2026-12-16.md", "Journal/Pomodoro"),
      true,
    );
    assert.equal(isSafeLogPath("2026-12-16-rough-pomodoro-log.md", ""), true);
  });

  void it("rejects paths outside logFolder, non-Markdown files, and unsafe segments", () => {
    assert.equal(isSafeLogPath("outside-folder/canary.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("outside-folder/canary.json", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Pomodoro2/2026-12-16.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("2026-12-16.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Journal/2026-12-16.md", "Journal/Pomodoro"), false);
    assert.equal(isSafeLogPath("sub/2026-12-16.md", ""), false);
    assert.equal(isSafeLogPath("Pomodoro/canary.txt", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Pomodoro/canary", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Pomodoro/.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Pomodoro/.hidden.md", "Pomodoro"), false);
    assert.equal(
      isSafeLogPath(".obsidian/plugins/rough-pomodoro/canary.txt", "Pomodoro"),
      false,
    );
    assert.equal(
      isSafeLogPath(".obsidian/plugins/rough-pomodoro/canary.md", ""),
      false,
    );
    assert.equal(isSafeLogPath("C:/Users/Public/canary.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Pomodoro/\u0000bad.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Pomodoro/ . /2026-12-16.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Pomodoro/../2026-12-16.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Pomodoro\\2026-12-16.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("/Pomodoro/2026-12-16.md", "Pomodoro"), false);
    assert.equal(isSafeLogPath("Pomodoro/2026-12-16.md", ".obsidian"), false);
  });
});

void describe("normalizePomodoroState", () => {
  void it("drops unsafe pendingLogs while preserving valid logs", () => {
    const validLog: PomodoroLog = {
      id: "valid-1",
      path: "Pomodoro/2026-12-16-rough-pomodoro-log.md",
      marker: "[Session:: valid-1]",
      markdown: "- 🍅 Focus [Session:: valid-1]\n",
    };
    const state = normalizePomodoroState({
      version: 1,
      settings: {
        logFolder: "Pomodoro",
        fileNameFormat: "YYYY-MM-DD-rough-pomodoro-log",
      },
      pendingLogs: [
        validLog,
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

    assert.deepEqual(state.pendingLogs, [validLog]);
  });

  void it("preserves logs generated by createWorkLog and createBreakLog for nested and root folders", () => {
    for (const logFolder of ["", "Pomodoro", "Journal/Pomodoro"]) {
      const state: PomodoroState = normalizePomodoroState({
        settings: { logFolder },
      });
      const now = Date.UTC(2026, 11, 16, 12, 0, 0);
      const workLog = createWorkLog(
        state,
        {
          id: "work-1",
          type: "work",
          phase: "focus",
          task: "Write tests",
          outcome: "completed",
          startedAt: now - 1500_000,
          plannedEndsAt: now,
          focusDurationMs: 1500_000,
        },
        now,
        "completed",
        "",
        "stop",
      );
      const breakLog = createBreakLog(
        state,
        {
          id: "break-1",
          type: "break",
          phase: "break",
          startedAt: now,
          endsAt: now + 300_000,
          breakDurationMs: 300_000,
        },
        now + 300_000,
      );

      const reloaded = normalizePomodoroState({
        ...state,
        pendingLogs: [workLog, breakLog],
      });
      assert.deepEqual(reloaded.pendingLogs, [workLog, breakLog]);
    }
  });
});

void describe("prebuilt main.js plugin confinement", () => {
  void it("prevents unsafe writes during onload, updateSetting, and direct append", async () => {
    const req = createRequire(import.meta.url);
    const Module = req("node:module") as {
      _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    };

    class MockPlugin {
      app: unknown;
      constructor(app: unknown) {
        this.app = app;
      }
      loadData(): Promise<unknown> {
        return Promise.resolve(null);
      }
      saveData(): Promise<void> {
        return Promise.resolve();
      }
      addCommand(): void {}
      addSettingTab(): void {}
      addRibbonIcon(): { setAttribute: () => void; remove: () => void } {
        return { setAttribute: () => {}, remove: () => {} };
      }
      addStatusBarItem(): {
        addClass: () => void;
        setAttribute: () => void;
        addEventListener: () => void;
        remove: () => void;
        textContent: string;
      } {
        return {
          addClass: () => {},
          setAttribute: () => {},
          addEventListener: () => {},
          remove: () => {},
          textContent: "",
        };
      }
      registerInterval(): void {}
    }

    const notices: string[] = [];
    class MockNotice {
      constructor(message: string) {
        notices.push(message);
      }
    }
    class MockTFile {}
    class MockTFolder {}
    class MockPluginSettingTab {}
    class MockSetting {}

    const originalLoad = Module._load;
    const originalWindow = globalThis.window;
    const originalNavigator = globalThis.navigator;
    const intervals: ReturnType<typeof setInterval>[] = [];

    try {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: {
          setInterval: (callback: () => void, ms?: number) => {
            const handle = setInterval(callback, ms);
            intervals.push(handle);
            return handle;
          },
          clearInterval,
        },
      });
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: { language: "en-US" },
      });

      Module._load = function (request: string, parent: unknown, isMain: boolean) {
        if (request === "obsidian") {
          return {
            App: class {},
            Notice: MockNotice,
            Plugin: MockPlugin,
            PluginSettingTab: MockPluginSettingTab,
            Setting: MockSetting,
            TFile: MockTFile,
            TFolder: MockTFolder,
            getLanguage: () => "en",
            requireApiVersion: () => true,
          };
        }
        return originalLoad.call(this, request, parent, isMain);
      };

      const mainPath = path.resolve(import.meta.dirname, "../main.js");
      delete req.cache[mainPath];
      const PomodoroPlugin = req(mainPath) as {
        default: new (app: unknown) => {
          state: PomodoroState;
          t: (key: string) => string;
          loadData: () => Promise<unknown>;
          onload: () => Promise<void>;
          onunload: () => void;
          append: (log: PomodoroLog) => Promise<void>;
          updateSetting: (key: string, value: string) => string | number | null;
        };
      };

      const createdFiles: string[] = [];
      const createdFolders: string[] = [];
      const mockApp = {
        vault: {
          getAbstractFileByPath: () => null,
          createFolder: (folderPath: string) => {
            createdFolders.push(folderPath);
            return Promise.resolve();
          },
          create: (filePath: string) => {
            createdFiles.push(filePath);
            return Promise.resolve();
          },
          modify: (filePath: string) => {
            createdFiles.push(String(filePath));
            return Promise.resolve();
          },
          cachedRead: () => Promise.resolve(""),
        },
      };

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

      const plugin = new PomodoroPlugin.default(mockApp);
      plugin.loadData = () => Promise.resolve(craftedData);
      await plugin.onload();
      await new Promise((resolve) => setTimeout(resolve, 10));

      assert.deepEqual(createdFiles, []);
      assert.deepEqual(createdFolders, []);
      assert.equal(plugin.state.pendingLogs.length, 0);

      assert.equal(plugin.updateSetting("logFolder", "C:/Users/Public/canary"), null);
      assert.equal(plugin.updateSetting("logFolder", ".obsidian/plugins"), null);
      assert.equal(plugin.state.settings.logFolder, "Pomodoro");

      for (const unsafePath of [
        "outside-folder/canary.md",
        ".obsidian/plugins/rough-pomodoro/canary.md",
        "C:/Users/Public/canary.md",
        "Pomodoro/canary.txt",
      ]) {
        await assert.rejects(
          () =>
            plugin.append({
              id: "direct",
              path: unsafePath,
              marker: "[Session:: direct]",
              markdown: "bad\n",
            }),
          { message: plugin.t("invalidLogFolder") },
        );
      }

      assert.deepEqual(createdFiles, []);
      assert.deepEqual(createdFolders, []);
      assert.ok(notices.length >= 2);

      await plugin.append({
        id: "valid",
        path: "Pomodoro/2026-12-16-rough-pomodoro-log.md",
        marker: "[Session:: valid]",
        markdown: "- 🍅 Focus [Session:: valid]\n",
      });
      assert.deepEqual(createdFolders, ["Pomodoro"]);
      assert.deepEqual(createdFiles, ["Pomodoro/2026-12-16-rough-pomodoro-log.md"]);
      plugin.onunload();
    } finally {
      for (const handle of intervals) clearInterval(handle);
      Module._load = originalLoad;
      if (originalWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        Object.defineProperty(globalThis, "window", {
          configurable: true,
          value: originalWindow,
        });
      }
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: originalNavigator,
      });
    }
  });
});
