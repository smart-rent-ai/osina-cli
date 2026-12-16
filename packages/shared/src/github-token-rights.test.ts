import { describe, expect, it } from "vitest"
import { GITHUB_FINE_GRAINED_PERMISSIONS, githubFineGrainedPermissionsText, githubFineGrainedTokenUrl } from "./github-token-rights.js"

describe("ссылка-заготовка тонкого ключа GitHub", () => {
  it("права, владелец и срок — параметрами формы GitHub", () => {
    const url = new URL(githubFineGrainedTokenUrl("barsukov-d/osina-cli-check"))
    expect(url.origin + url.pathname).toBe("https://github.com/settings/personal-access-tokens/new")
    const q = url.searchParams
    expect(q.get("target_name")).toBe("barsukov-d")
    expect(q.get("name")).toBe("Osina osina-cli-check")
    expect(q.get("expires_in")).toBe("90")
    expect(q.get("contents")).toBe("write")
    expect(q.get("pull_requests")).toBe("write")
    expect(q.get("workflows")).toBe("write")
    expect(q.get("actions")).toBe("read")
    expect(q.get("statuses")).toBe("read")
    expect(q.get("deployments")).toBe("read")
    expect(q.get("metadata")).toBe("read")
  })

  it("без репозитория — без владельца; имя не длиннее 40 знаков", () => {
    const q = new URL(githubFineGrainedTokenUrl(null)).searchParams
    expect(q.has("target_name")).toBe(false)
    const long = new URL(githubFineGrainedTokenUrl(`o/${"x".repeat(60)}`)).searchParams
    expect((long.get("name") ?? "").length).toBeLessThanOrEqual(40)
  })

  it("у каждого названия своё имя параметра; права «Checks» у тонкого ключа нет", () => {
    for (const p of GITHUB_FINE_GRAINED_PERMISSIONS) expect(p.params.length).toBe(p.names.length)
    expect(githubFineGrainedPermissionsText()).not.toContain("Checks")
  })
})
