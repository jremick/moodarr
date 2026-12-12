import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { updateAdminSettings } from "../src/server/admin/configStore";
import { loadConfig } from "../src/server/config";

const temporaryDirectories: string[] = [];
const fixtureIntegrations = {
  plex: { baseUrl: "https://plex.example", token: randomUUID() },
  seerr: { baseUrl: "https://seerr.example", apiKey: randomUUID() }
};

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("persisted settings", () => {
  it("defaults new installations and a cleared model to GPT-6 Luna without enabling a provider", () => {
    const { directory, configPath } = temporaryConfigPath();
    writeFileSync(configPath, JSON.stringify({}));
    const config = loadTestConfig(directory, configPath);
    expect(config.ai).toMatchObject({ provider: "none", openaiModel: "gpt-6-luna", openaiReasoningEffort: "none", openaiServiceTier: "fast" });
    updateAdminSettings(config, { ai: { openaiModel: "custom-model" } });
    updateAdminSettings(config, { ai: { openaiModel: "" } });
    expect(config.ai.openaiModel).toBe("gpt-6-luna");
    expect(loadTestConfig(directory, configPath).ai.openaiModel).toBe("gpt-6-luna");
  });

  it.each(["gpt-5.6-luna", "custom-model"])("preserves an existing administrator-selected %s profile", (openaiModel) => {
    const { directory, configPath } = temporaryConfigPath();
    writeFileSync(configPath, JSON.stringify({ ai: { openaiModel, openaiReasoningEffort: "high", openaiServiceTier: "default" } }));
    expect(loadTestConfig(directory, configPath).ai).toMatchObject({ openaiModel, openaiReasoningEffort: "high", openaiServiceTier: "default" });
  });

  it("fails safely and preserves malformed settings", () => {
    const { directory, configPath } = temporaryConfigPath();
    const malformed = '{"plex":';
    writeFileSync(configPath, malformed);

    expect(() => loadTestConfig(directory, configPath)).toThrow(/could not be read or parsed/i);
    expect(readFileSync(configPath, "utf8")).toBe(malformed);
  });

  it("atomically replaces valid settings without leaving temporary files", () => {
    const { directory, configPath } = temporaryConfigPath();
    writeFileSync(configPath, JSON.stringify({ sync: { intervalMinutes: 15 } }));
    const config = loadTestConfig(directory, configPath);

    updateAdminSettings(config, { sync: { intervalMinutes: 45 } });

    expect(JSON.parse(readFileSync(configPath, "utf8"))).toMatchObject({ sync: { intervalMinutes: 45 } });
    expect(readdirSync(directory).filter((name) => name.includes(".tmp-"))).toEqual([]);
  });

  it("does not mutate live settings when persistence fails", () => {
    const { directory, configPath } = temporaryConfigPath();
    writeFileSync(configPath, JSON.stringify({ sync: { intervalMinutes: 15 } }));
    const config = loadTestConfig(directory, configPath);
    config.configPath = "/moodarr-read-only/config.json";

    expect(() => updateAdminSettings(config, { sync: { intervalMinutes: 45 } })).toThrow();
    expect(config.sync.intervalMinutes).toBe(15);
  });

  it("drops old credentials immediately when fixture mode allows changing integration origins", () => {
    const { directory, configPath } = temporaryConfigPath();
    const config = loadTestConfig(directory, configPath);
    updateAdminSettings(config, fixtureIntegrations);

    const updated = updateAdminSettings(config, {
      plex: { baseUrl: "https://new-plex.example" },
      seerr: { baseUrl: "https://seerr.example:8443" }
    });

    expect(updated.plex.tokenConfigured).toBe(false);
    expect(updated.seerr.apiKeyConfigured).toBe(false);
    const reloaded = loadTestConfig(directory, configPath);
    expect(config.plex).toEqual(reloaded.plex);
    expect(config.seerr).toEqual(reloaded.seerr);
    expect(config.knownSecrets).toEqual(expect.arrayContaining([fixtureIntegrations.plex.token, fixtureIntegrations.seerr.apiKey]));
    expect(() => updateAdminSettings(config, { fixtureMode: false })).toThrow(/Plex token/);
    updateAdminSettings(config, { plex: { token: randomUUID() } });
    expect(() => updateAdminSettings(config, { fixtureMode: false })).toThrow(/Seerr API key/);
    expect(config.fixtureMode).toBe(true);
  });

  it("keeps credentials for path changes and accepts explicit replacements for new origins", () => {
    const { directory, configPath } = temporaryConfigPath();
    const config = loadTestConfig(directory, configPath);
    updateAdminSettings(config, fixtureIntegrations);

    updateAdminSettings(config, {
      plex: { baseUrl: "https://plex.example:443/library" },
      seerr: { baseUrl: "https://seerr.example/requests" }
    });
    expect(config.plex.token).toBe(fixtureIntegrations.plex.token);
    expect(config.seerr.apiKey).toBe(fixtureIntegrations.seerr.apiKey);

    const replacement = {
      plex: { baseUrl: "https://new-plex.example", token: randomUUID() },
      seerr: { baseUrl: "https://new-seerr.example", apiKey: randomUUID() }
    };
    updateAdminSettings(config, replacement);
    expect(config.plex.token).toBe(replacement.plex.token);
    expect(config.seerr.apiKey).toBe(replacement.seerr.apiKey);
  });

  it("reloads an explicitly saved Luna Fast profile without applying the legacy Standard fallback", () => {
    const { directory, configPath } = temporaryConfigPath();
    writeFileSync(configPath, JSON.stringify({}));
    const config = loadTestConfig(directory, configPath);

    updateAdminSettings(config, {
      ai: {
        openaiModel: "gpt-5.6-luna",
        openaiReasoningEffort: "none",
        openaiServiceTier: "fast"
      }
    });

    expect(loadTestConfig(directory, configPath).ai).toMatchObject({
      openaiModel: "gpt-5.6-luna",
      openaiReasoningEffort: "none",
      openaiServiceTier: "fast"
    });
  });
});

function temporaryConfigPath() {
  const directory = mkdtempSync(join(tmpdir(), "moodarr-config-test-"));
  temporaryDirectories.push(directory);
  return { directory, configPath: join(directory, "config.json") };
}

function loadTestConfig(directory: string, configPath: string) {
  return loadConfig({
    MOODARR_DATA_DIR: directory,
    MOODARR_CONFIG_PATH: configPath,
    MOODARR_FIXTURE_MODE: "true",
    MOODARR_REQUIRE_ADMIN_TOKEN: "false",
    MOODARR_API_HOST: "127.0.0.1"
  });
}
