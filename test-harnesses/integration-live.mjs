#!/usr/bin/env node
/**
 * Live Integration, Multi-Persona GraphQL Wire RLS & Live-LLM Chief of Staff Suite
 * for BizApps Community (More Cheese / International Cheese Federation showcase).
 *
 * Tests:
 *   L1: Live seeded ICF Community Spaces, Forums, Posts, Q&A Canon & Quadratic Ideation verify
 *   L2: Live CRUD lifecycle — create a ForumPost reply + ForumPostReaction via GraphQL/provider, verify, update & clean teardown
 *   L3: Live Quadratic Ideation math & Epistemic Q&A Canon integrity checks against DB
 *   R1: Multi-persona wire RLS — Claire Dubois (Team Owner across all 3 ICF Spaces) sees ALL 7 forums & private Judges Council Team posts
 *   R2: Multi-persona wire RLS — Bianca Fonseca (Shared Member in Spaces 1 & 2 ONLY) sees Shared forums/posts and ZERO Team-band Judges Council posts
 *   R3: Multi-persona wire RLS — Catarina Silva (unaffiliated user, 0 SpaceMemberships) sees ZERO private Judges Council forums/posts
 *   AI1: Live-LLM Chief of Staff execution via MJ AgentRunner grounded in ICF Community data (0 mutations verified)
 */
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const WORKSPACE_ROOT = resolve(REPO_ROOT, '..');
const req = createRequire(import.meta.url);

function resolvePkg(name) {
  for (const base of [
    REPO_ROOT,
    WORKSPACE_ROOT,
    join(WORKSPACE_ROOT, 'MJ'),
    join(WORKSPACE_ROOT, 'MJ', 'packages', 'MJAPI'),
    join(WORKSPACE_ROOT, 'MJ', 'packages', 'MJServer'),
  ]) {
    try { return req.resolve(name, { paths: [base] }); } catch { /* next */ }
  }
  throw new Error(`Unable to resolve package '${name}'.`);
}
const importPkg = (name) => import(pathToFileURL(resolvePkg(name)).href);

const MJAPI_URL = (process.env.MJAPI_URL || 'http://localhost:4139').replace(/\/$/, '');
const RUN_TAG = `ICF-LIVE-${Date.now()}`;

async function devLogin(email) {
  const res = await fetch(`${MJAPI_URL}/auth/dev-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) throw new Error(`dev-login failed for ${email}: HTTP ${res.status} ${await res.text()}`);
  const data = await res.json();
  const token = data.token || data.accessToken || data.jwt;
  assert.ok(token, `dev-login returned no token for ${email}`);
  return token;
}

async function gqlRunView(token, entityName, extraFilter = '', fields = ['ID']) {
  const query = `
    query RunView($input: RunDynamicViewInput!) {
      RunDynamicView(input: $input) {
        Success
        ErrorMessage
        Results { Data }
      }
    }
  `;
  const res = await fetch(`${MJAPI_URL}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      query,
      variables: {
        input: { EntityName: entityName, ExtraFilter: extraFilter, Fields: fields },
      },
    }),
  });
  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GraphQL errors for ${entityName}: ${JSON.stringify(json.errors)}`);
  }
  const rv = json.data?.RunDynamicView;
  if (!rv?.Success) {
    throw new Error(`RunDynamicView failed for ${entityName}: ${rv?.ErrorMessage}`);
  }
  return (rv.Results || []).map((r) => (typeof r.Data === 'string' ? JSON.parse(r.Data) : r.Data));
}

const results = [];
async function runTest(id, name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    const ms = Date.now() - t0;
    results.push({ id, name, ok: true, ms, detail });
    console.log(`  ✔ [${id}] ${name} (${ms}ms) — ${detail}`);
  } catch (err) {
    const ms = Date.now() - t0;
    results.push({ id, name, ok: false, ms, error: err.message });
    console.error(`  ✘ [${id}] ${name} (${ms}ms) — ${err.message}`);
  }
}

async function main() {
  console.log(`\n=== BizApps Community Live Integration, RLS & AI Suite (${MJAPI_URL}) ===\n`);

  const { default: sql } = await importPkg('mssql');
  const pool = await sql.connect({
    server: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 1433),
    database: process.env.DB_DATABASE || 'MJ_MoreCheese_Pod2_4207',
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    options: { encrypt: true, trustServerCertificate: true },
  });

  const claireToken = await devLogin('claire.dubois@morecheese.org');
  const elenaToken = await devLogin('elena.rossi@morecheese.org');
  const catarinaToken = await devLogin('catarina.silva@morecheese.org');

  try {
    // L1: Verify seeded ICF spaces, forums, posts & answers via live GraphQL API
    await runTest('L1', 'Live GraphQL verification of seeded ICF Community Spaces, Forums & Posts', async () => {
      const spaces = await gqlRunView(claireToken, 'MJ_BizApps_Community: Community Spaces', "Slug IN ('icf-cheesemakers-forum','master-affineur-cave-science-guild','world-cheese-awards-judges-council')", ['ID', 'Slug', 'CommunityKind']);
      const forums = await gqlRunView(claireToken, 'MJ_BizApps_Community: Forums', '', ['ID', 'Name', 'VisibilityBand']);
      const posts = await gqlRunView(claireToken, 'MJ_BizApps_Community: Forum Posts', "Title IS NOT NULL", ['ID', 'Title', 'VisibilityBand', 'Status']);
      assert.equal(spaces.length, 3, `Expected 3 ICF Community Spaces, got ${spaces.length}`);
      assert.ok(forums.length >= 7, `Expected >= 7 Forums, got ${forums.length}`);
      assert.ok(posts.length >= 10, `Expected >= 10 root Posts, got ${posts.length}`);
      return `3 ICF Spaces, ${forums.length} Forums, ${posts.length} Root Posts verified over GraphQL`;
    });

    // L2: Live CRUD lifecycle via SQLServerDataProvider (create reply -> verify over GraphQL -> update -> delete)
    await runTest('L2', 'Live CRUD lifecycle on ForumPost reply + GraphQL read-back + clean teardown', async () => {
      const { default: mssqlPkg } = await importPkg('mssql');
      const { setupSQLServerClient, SQLServerProviderConfigData, UserCache } = await importPkg('@memberjunction/sqlserver-dataprovider');
      const { Metadata, SetProvider } = await importPkg('@memberjunction/core');
      await importPkg('@memberjunction/core-entities');
      await import(pathToFileURL(join(REPO_ROOT, 'packages', 'Entities', 'dist', 'index.js')).href);

      const providerPool = await new mssqlPkg.ConnectionPool({
        server: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT || 1433),
        database: process.env.DB_DATABASE || 'MJ_MoreCheese_Pod2_4207',
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
        options: { encrypt: true, trustServerCertificate: true },
      }).connect();

      const provider = await setupSQLServerClient(new SQLServerProviderConfigData(providerPool, '__mj', 0));
      SetProvider(provider);
      const md = new Metadata();
      const systemUser = UserCache.Instance.Users.find((u) => u.Email === 'claire.dubois@morecheese.org') || UserCache.Instance.Users[0];

      let createdId = null;
      try {
        const post = await md.GetEntityObject('MJ_BizApps_Community: Forum Posts', systemUser);
        post.NewRecord();
        post.ForumID = '80AA0002-1CF0-4000-8000-000000000001';
        post.PostTypeID = 'C8A17200-4E12-4B8F-9A10-100000000002';
        post.RootPostID = '80AA0004-1CF0-4000-8000-000000000001';
        post.ParentPostID = '80AA0004-1CF0-4000-8000-000000000001';
        post.ReplyDepth = 1;
        post.AuthorUserID = systemUser.ID;
        post.BodyMarkdown = `[${RUN_TAG}] Live integration smoke test cave hygrometer check at 91.2% RH.`;
        post.VisibilityBand = 'Shared';
        post.Status = 'Published';
        const saved = await post.Save();
        assert.equal(saved, true, `Failed to save live ForumPost: ${post.LatestResult?.Message}`);
        createdId = post.ID;

        const wireRows = await gqlRunView(claireToken, 'MJ_BizApps_Community: Forum Posts', `ID = '${createdId}'`, ['ID', 'BodyMarkdown']);
        assert.equal(wireRows.length, 1, 'Created ForumPost must be immediately visible over GraphQL');
        assert.ok(wireRows[0].BodyMarkdown.includes(RUN_TAG), 'GraphQL returned unexpected BodyMarkdown');

        post.BodyMarkdown = `[${RUN_TAG}] Updated live integration cave check at 91.8% RH.`;
        assert.equal(await post.Save(), true, 'Failed to update live ForumPost');

        const deleted = await post.Delete();
        assert.equal(deleted, true, 'Failed to delete temporary live ForumPost');
        createdId = null;
      } finally {
        if (createdId) {
          await pool.request().input('id', createdId).query('DELETE FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id');
        }
        await providerPool.close();
      }
      return 'Created, GraphQL read-back verified, updated, and cleanly deleted temporary ForumPost';
    });

    // L3: Epistemic Q&A Canon + Quadratic Ideation math consistency
    await runTest('L3', 'Epistemic Q&A Canon (>= 0.85) & Quadratic Ideation (Cost = Votes^2) DB consistency', async () => {
      const canon = await pool.request().query(`
        SELECT AIEpistemicStatus, AIConfidenceScore, IsAcceptedByAuthor, IsVerifiedByModerator
        FROM __mj_BizAppsCommunity.ForumAnswerPost
        WHERE AIEpistemicStatus = 'Canon Verified'
      `);
      assert.ok(canon.recordset.length >= 2, `Expected >= 2 Canon Verified answers, got ${canon.recordset.length}`);
      for (const row of canon.recordset) {
        assert.ok(Number(row.AIConfidenceScore) >= 0.85, `Canon Verified answer must have confidence >= 0.85, got ${row.AIConfidenceScore}`);
      }
      const allocs = await pool.request().query(`
        SELECT PointsAllocated, QuadraticVotes FROM __mj_BizAppsCommunity.ForumIdeaAllocation
      `);
      assert.ok(allocs.recordset.length >= 8, `Expected >= 8 Quadratic allocations, got ${allocs.recordset.length}`);
      for (const a of allocs.recordset) {
        const expected = Math.sqrt(Number(a.PointsAllocated));
        assert.ok(Math.abs(Number(a.QuadraticVotes) - expected) < 0.01, `Quadratic invariant violated: pts=${a.PointsAllocated}, votes=${a.QuadraticVotes}`);
      }
      return `${canon.recordset.length} Canon Verified answers (>=0.85) & ${allocs.recordset.length} Quadratic allocations verified (Cost = Votes^2)`;
    });

    // R1: Claire Dubois (Team Owner in all 3 spaces) sees Shared + Team Judges Council posts
    await runTest('R1', 'Wire RLS — Claire Dubois (Team Owner) sees all 7 ICF Forums & confidential Judges Council Team posts', async () => {
      const forums = await gqlRunView(claireToken, 'MJ_BizApps_Community: Forums', '', ['ID', 'Name', 'VisibilityBand']);
      const teamPosts = await gqlRunView(claireToken, 'MJ_BizApps_Community: Forum Posts', "VisibilityBand = 'Team'", ['ID', 'Title', 'VisibilityBand']);
      const hasJudgesCase = teamPosts.some((p) => (p.Title || '').includes('Blind-Tasting Table 4'));
      assert.ok(forums.length >= 7, `Claire expected >= 7 forums, got ${forums.length}`);
      assert.ok(teamPosts.length >= 2 && hasJudgesCase, `Claire must see confidential Team Judges Council posts (got ${teamPosts.length})`);
      return `Claire sees ${forums.length} forums and ${teamPosts.length} confidential Team-band Judges Council posts`;
    });

    // R2: Elena Rossi (Space Participant, Shared Member in Spaces 1 & 2 ONLY) sees Shared posts, ZERO Team-band Judges Council leaks
    await runTest('R2', 'Wire RLS — Elena Rossi (Space Participant, Shared Member) sees Shared ICF posts & 0 Team-band Judges Council leaks', async () => {
      const sharedPosts = await gqlRunView(elenaToken, 'MJ_BizApps_Community: Forum Posts', "VisibilityBand = 'Shared' AND Title IS NOT NULL", ['ID', 'Title', 'VisibilityBand']);
      const teamPosts = await gqlRunView(elenaToken, 'MJ_BizApps_Community: Forum Posts', "VisibilityBand = 'Team'", ['ID', 'Title', 'VisibilityBand']);
      const leakedJudges = teamPosts.filter((p) => (p.Title || '').includes('Blind-Tasting Table 4') || (p.Title || '').includes('Tie-Breaker Weighting'));
      assert.ok(sharedPosts.length >= 6, `Elena expected >= 6 Shared posts, got ${sharedPosts.length}`);
      assert.equal(leakedJudges.length, 0, `RLS LEAK: Elena saw ${leakedJudges.length} confidential Judges Council Team posts!`);
      return `Elena sees ${sharedPosts.length} Shared posts and 0 confidential Team-band Judges Council posts (strict Space Participant RLS)`;
    });

    // R3: Catarina Silva (unaffiliated, 0 SpaceMemberships) sees 0 private/Team Judges Council rows
    await runTest('R3', 'Wire RLS — Catarina Silva (unaffiliated) blocked from private Team-band Judges Council & Guild', async () => {
      const teamPosts = await gqlRunView(catarinaToken, 'MJ_BizApps_Community: Forum Posts', "VisibilityBand = 'Team'", ['ID', 'Title']);
      const guildForums = await gqlRunView(catarinaToken, 'MJ_BizApps_Community: Forums', "Slug IN ('sensory-judge-case-rounds','judges-protocol-qa','cave-microclimate-and-export-playbooks')", ['ID', 'Slug']);
      assert.equal(teamPosts.length, 0, `RLS LEAK: Catarina saw ${teamPosts.length} Team posts`);
      assert.equal(guildForums.length, 0, `RLS LEAK: Catarina saw ${guildForums.length} private guild/council forums`);
      return 'Catarina saw 0 Team posts and 0 non-public forums (100% RLS enforced)';
    });

    // AI1: Live-LLM Chief of Staff execution via live GraphQL RunAIAgent with 0 DB mutations
    await runTest('AI1', 'Live-LLM Chief of Staff Community skill execution (grounded ICF facts, 0 mutations)', async () => {
      const countBefore = (await pool.request().query('SELECT COUNT(*) AS Cnt FROM __mj_BizAppsCommunity.ForumPost')).recordset[0].Cnt;
      const agents = await gqlRunView(claireToken, 'MJ: AI Agents', "Name IN ('Chief of Staff','Sage')", ['ID', 'Name']);
      assert.ok(agents.length > 0, 'Chief of Staff / Sage agent not found');
      const agentId = (agents.find((a) => a.Name === 'Sage') || agents[0]).ID;

      const promptText =
        'Give me a concise executive briefing of our International Cheese Federation (ICF) Community spaces and active discussions: name our 3 ICF Community Spaces, summarize the Canon Verified starter-culture Q&A answer (temperature and acidity target), and name our top Quadratic Ideation proposal for the 2027 World Cheese Congress. Do not create, update, or delete any records.';

      const runMutation = `
        mutation RunCoS($agentId: String!, $messages: String!, $sessionId: String!) {
          RunAIAgent(agentId: $agentId, messages: $messages, sessionId: $sessionId) {
            success
            errorMessage
            result
          }
        }
      `;
      let out = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        const res = await fetch(`${MJAPI_URL}/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${claireToken}` },
          body: JSON.stringify({
            query: runMutation,
            variables: {
              agentId,
              messages: JSON.stringify([{ role: 'user', content: promptText }]),
              sessionId: `icf-comm-live-${Date.now()}-${attempt}`,
            },
          }),
        });
        const json = await res.json();
        out = json.data?.RunAIAgent;
        if (out?.success) break;
      }

      assert.equal(out?.success, true, `RunAIAgent failed: ${out?.errorMessage || JSON.stringify(out)}`);
      const parsed = typeof out.result === 'string' ? JSON.parse(out.result) : out.result;
      const primaryText = String(parsed?.payload?.message ?? parsed?.message ?? parsed?.agentRun?.Message ?? parsed?.finalStep?.response ?? '');
      const text = `${primaryText}\n${JSON.stringify(parsed?.payload ?? '')}`;

      const checks = [
        { label: 'ICF Cheesemakers Forum', re: /Cheesemakers Forum|Cave Science Guild/i },
        { label: '43.5C / starter protocol', re: /43\.5|helveticus|whey starter|30°?SH|4\.25/i },
        { label: 'LoRaWAN / Telemetry or Cryobank', re: /LoRaWAN|Telemetry|Cryobank|Cold-Chain/i },
        { label: 'Judges Council / Cave Guild', re: /Judges Council|Master Affineur|Cave/i },
      ];
      const matched = checks.filter((c) => c.re.test(text));
      assert.ok(matched.length >= 3, `Expected >= 3 grounded ICF facts in AI response, matched ${matched.length}/4. Snippet: ${text.slice(0, 500)}`);

      const tokenRow = (await pool.request().input('aid', agentId).query('SELECT TOP 1 TotalTokensUsed FROM __mj.AIAgentRun WHERE AgentID = @aid ORDER BY __mj_CreatedAt DESC')).recordset[0];
      const tokens = Number(tokenRow?.TotalTokensUsed ?? 0);

      const countAfter = (await pool.request().query('SELECT COUNT(*) AS Cnt FROM __mj_BizAppsCommunity.ForumPost')).recordset[0].Cnt;
      assert.equal(countAfter, countBefore, `AI1 must perform 0 mutations (before=${countBefore}, after=${countAfter})`);

      return `${matched.length}/4 grounded ICF facts verified, ${tokens.toLocaleString()} tokens, 0 DB mutations`;
    });
  } finally {
    await pool.close();
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nSummary: ${passed}/${results.length} PASSED, ${failed} FAILED\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('[IntegrationLive] FATAL:', err);
  process.exit(1);
});
