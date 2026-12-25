#!/usr/bin/env node
/**
 * Self-contained, idempotent More Cheese (International Cheese Federation) Showcase Seeder
 * for BizApps Community (`__mj_BizAppsCommunity` + parent `__mj_BizAppsCollaboration.Space`).
 *
 * Seeds:
 * - 3 ICF Community Spaces (with `SpaceMember` rows enforcing native `RecordAccessGrant` / `MJ: Entity Access Policies` RLS):
 *   1. ICF Cheesemakers Forum (Association Wide — Shared band: Claire Owner/Team, Bianca/Marco/Haruto/Astrid/Henri Shared)
 *   2. Master Affineur & Cave Science Guild (Special Interest Group — Shared band: Claire Owner/Team, Bianca/Marco/Astrid Shared)
 *   3. World Cheese Awards Judges Council (Working Group — Team-band private forums: Claire Owner/Team ONLY; Bianca & Catarina excluded for RLS)
 * - 7 Forums covering all 6 ForumTypes (General Discussion, Q&A Knowledge Base, Quadratic Ideation Campaign,
 *   Playbooks & Collaborative Docs, Peer Case Rounds [Team], Live Events & AMAs, Judges Calibration Q&A [Team])
 * - 8 Official ICF Topic Tags + Post Tag links
 * - 16 Rich ICF Posts & Replies:
 *   * Starter-Culture Q&A with Canon Verified answer (`0.960` AI confidence) + Living Thread Synthesis
 *   * Washed-Rind Cave Humidity Q&A with Canon Verified answer (`0.940` AI confidence)
 *   * Cave Aging & Spruce Shelving multi-turn discussion with Living Thread Synthesis (`SummaryMarkdown`)
 *   * 3 Quadratic Ideation proposals (`2027 World Cheese Congress` 100-point wallet) with real `ForumIdeaAllocation` rows
 *   * Collaborative Playbook post (`Raw-Milk Lactic Acid Fermentation Curve Guide`)
 *   * Live Master Affineur AMA (`Live AMA: Natural Cave Microclimates & Rind Ecology with Henri Moreau`)
 *   * Interactive Sensory Defect Quiz (`ForumInteractivePost` + `Artifact` + `ArtifactVersion` + 2 `ForumInteractiveSession` scores)
 *   * Private Team-band Peer Case Round (`Team` RLS boundary: Judges Panel Blind-Tasting Calibration Anomaly)
 *   * Private Team-band Judges Q&A (`Team` RLS boundary: Scoring Tie-Breaker Protocol for PDO Alpine Cheeses)
 * - Reactions (`Upvote`, `Helpful`, `Insightful`), Member Reputation Profiles (`CommunityMemberProfile`), and Forum Roles.
 *
 * Safe to run repeatedly (idempotent deterministic UUIDs; zero proprietary references).
 */
import { existsSync } from 'node:fs';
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
  ]) {
    try { return req.resolve(name, { paths: [base] }); } catch { /* next */ }
  }
  throw new Error(`Unable to resolve package '${name}'. Run inside a MemberJunction workspace.`);
}
const importPkg = (name) => import(pathToFileURL(resolvePkg(name)).href);

const makeUuid = (prefix, seq) => `${prefix}-1CF0-4000-8000-${String(seq).padStart(12, '0')}`;

// Well-known Community & Collaboration metadata GUIDs
const COLLAB = {
  SPACE_TYPE_COMMUNITY: '2B2C14A8-CCD6-4835-A1BD-969C54236D57',
  ROLE_OWNER: '69090145-C214-4C16-83C5-9D0F1F3B6DE4',
  ROLE_MEMBER: '03AD14E2-341A-4AC6-BA9D-E7AA5B31647B',
};

const FORUM_TYPE = {
  GENERAL: 'C8A17100-4E12-4B8F-9A10-100000000001',
  QA: 'C8A17100-4E12-4B8F-9A10-100000000002',
  IDEATION: 'C8A17100-4E12-4B8F-9A10-100000000003',
  PLAYBOOKS: 'C8A17100-4E12-4B8F-9A10-100000000004',
  CASE_ROUNDS: 'C8A17100-4E12-4B8F-9A10-100000000005',
  LIVE_AMA: 'C8A17100-4E12-4B8F-9A10-100000000006',
};

const POST_TYPE = {
  DISCUSSION: 'C8A17200-4E12-4B8F-9A10-100000000001',
  REPLY: 'C8A17200-4E12-4B8F-9A10-100000000002',
  COMMENT: 'C8A17200-4E12-4B8F-9A10-100000000003',
  QUESTION: 'C8A17200-4E12-4B8F-9A10-100000000004',
  ANSWER: 'C8A17200-4E12-4B8F-9A10-100000000005',
  IDEA: 'C8A17200-4E12-4B8F-9A10-100000000006',
  DOC: 'C8A17200-4E12-4B8F-9A10-100000000008',
  CASE_REVIEW: 'C8A17200-4E12-4B8F-9A10-100000000011',
  LIVE_AMA: 'C8A17200-4E12-4B8F-9A10-100000000012',
  INTERACTIVE: 'C8A17200-4E12-4B8F-9A10-100000000013',
};

const FORUM_ROLE = {
  ADMIN: 'C8A17300-4E12-4B8F-9A10-100000000001',
  MODERATOR: 'C8A17300-4E12-4B8F-9A10-100000000002',
  EXPERT: 'C8A17300-4E12-4B8F-9A10-100000000004',
  CONTRIBUTOR: 'C8A17300-4E12-4B8F-9A10-100000000005',
};

const IDS = {
  // 3 ICF Community Spaces
  SPACE_FORUM: makeUuid('80AA0001', 1),
  SPACE_CAVE_GUILD: makeUuid('80AA0001', 2),
  SPACE_JUDGES: makeUuid('80AA0001', 3),
  // 7 Forums
  FORUM_CAVE_TALK: makeUuid('80AA0002', 1),
  FORUM_STARTER_QA: makeUuid('80AA0002', 2),
  FORUM_CONGRESS_IDEAS: makeUuid('80AA0002', 3),
  FORUM_PLAYBOOKS: makeUuid('80AA0002', 4),
  FORUM_AMA: makeUuid('80AA0002', 5),
  FORUM_JUDGES_CASES: makeUuid('80AA0002', 6),
  FORUM_JUDGES_QA: makeUuid('80AA0002', 7),
  // Topic Tags
  TAG_STARTER: makeUuid('80AA0003', 1),
  TAG_CAVE: makeUuid('80AA0003', 2),
  TAG_RAW_MILK: makeUuid('80AA0003', 3),
  TAG_SENSORY: makeUuid('80AA0003', 4),
  TAG_COLD_CHAIN: makeUuid('80AA0003', 5),
  TAG_CONGRESS: makeUuid('80AA0003', 6),
  TAG_JUDGING: makeUuid('80AA0003', 7),
  // Posts
  POST_DISC_CAVE: makeUuid('80AA0004', 1),
  POST_DISC_CAVE_R1: makeUuid('80AA0004', 2),
  POST_DISC_CAVE_R2: makeUuid('80AA0004', 3),
  POST_DISC_CAVE_R3: makeUuid('80AA0004', 4),
  POST_QA_STARTER: makeUuid('80AA0004', 5),
  POST_QA_STARTER_ANS1: makeUuid('80AA0004', 6),
  POST_QA_STARTER_ANS2: makeUuid('80AA0004', 7),
  POST_QA_RIND: makeUuid('80AA0004', 8),
  POST_QA_RIND_ANS1: makeUuid('80AA0004', 9),
  POST_IDEA_1: makeUuid('80AA0004', 10),
  POST_IDEA_2: makeUuid('80AA0004', 11),
  POST_IDEA_3: makeUuid('80AA0004', 12),
  POST_PLAYBOOK_1: makeUuid('80AA0004', 13),
  POST_AMA_1: makeUuid('80AA0004', 14),
  POST_INTERACTIVE_1: makeUuid('80AA0004', 15),
  POST_JUDGES_CASE: makeUuid('80AA0004', 16),
  POST_JUDGES_QA: makeUuid('80AA0004', 17),
  // Artifact for Interactive Experience
  ART_QUIZ: makeUuid('80AA0008', 1),
  ART_QUIZ_VER: makeUuid('80AA0008', 2),
};

async function ensureUser(pool, { id, name, firstName, lastName, email }) {
  const existing = await pool.request()
    .input('email', email)
    .query('SELECT ID FROM __mj.[User] WHERE Email = @email');
  if (existing.recordset.length > 0) return existing.recordset[0].ID;
  await pool.request()
    .input('id', id).input('name', name).input('fn', firstName).input('ln', lastName).input('email', email)
    .query(`
      INSERT INTO __mj.[User] (ID, Name, FirstName, LastName, Email, Type, IsActive, __mj_CreatedAt, __mj_UpdatedAt)
      VALUES (@id, @name, @fn, @ln, @email, 'User', 1, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET())
    `);
  return id;
}

async function execUpsert(pool, checkSql, insertSql, updateSql, params) {
  const checkReq = pool.request();
  for (const [k, v] of Object.entries(params)) checkReq.input(k, v);
  const exists = (await checkReq.query(checkSql)).recordset.length > 0;
  const mutReq = pool.request();
  for (const [k, v] of Object.entries(params)) mutReq.input(k, v);
  if (!exists) {
    await mutReq.query(insertSql);
  } else if (updateSql) {
    await mutReq.query(updateSql);
  }
}

async function main() {
  const dbName = process.env.DB_DATABASE || 'MJ_MoreCheese_Pod2_4207';
  console.log(`\n=== Seeding More Cheese (ICF) Showcase for BizApps Community (DB=${dbName}) ===\n`);

  const { default: sql } = await importPkg('mssql');
  const pool = await sql.connect({
    server: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 1433),
    database: dbName,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    options: { encrypt: true, trustServerCertificate: true },
  });

  try {
    // 1. Resolve / ensure public-safe ICF personas
    const claireId = await ensureUser(pool, {
      id: 'C1A10001-D0B0-4E5F-8A10-1CF000000001',
      name: 'Claire Dubois', firstName: 'Claire', lastName: 'Dubois', email: 'claire.dubois@morecheese.org',
    });
    const biancaId = await ensureUser(pool, {
      id: 'C1A10001-D0B0-4E5F-8A10-1CF000000002',
      name: 'Bianca Fonseca', firstName: 'Bianca', lastName: 'Fonseca', email: 'bianca.fonseca@morecheese.org',
    });
    const marcoId = await ensureUser(pool, {
      id: 'C1A10001-D0B0-4E5F-8A10-1CF000000003',
      name: 'Marco Bellini', firstName: 'Marco', lastName: 'Bellini', email: 'marco.bellini@morecheese.org',
    });
    const harutoId = await ensureUser(pool, {
      id: 'C1A10001-D0B0-4E5F-8A10-1CF000000004',
      name: 'Haruto Yamamoto', firstName: 'Haruto', lastName: 'Yamamoto', email: 'haruto.yamamoto@morecheese.org',
    });
    const astridId = await ensureUser(pool, {
      id: 'C1A10001-D0B0-4E5F-8A10-1CF000000005',
      name: 'Astrid Lindqvist', firstName: 'Astrid', lastName: 'Lindqvist', email: 'astrid.lindqvist@morecheese.org',
    });
    const henriId = await ensureUser(pool, {
      id: 'C1A10001-D0B0-4E5F-8A10-1CF000000006',
      name: 'Henri Moreau', firstName: 'Henri', lastName: 'Moreau', email: 'henri.moreau@morecheese.org',
    });
    const elenaId = await ensureUser(pool, {
      id: 'C1A10001-D0B0-4E5F-8A10-1CF000000013',
      name: 'Elena Rossi', firstName: 'Elena', lastName: 'Rossi', email: 'elena.rossi@morecheese.org',
    });
    // Ensure Elena holds ONLY the RLS-enforced 'Space Participant' role (no unfiltered UI/Developer bypass)
    await pool.request()
      .input('uid', elenaId)
      .query(`
        DECLARE @spRoleId UNIQUEIDENTIFIER = (SELECT TOP 1 ID FROM __mj.Role WHERE Name = 'Space Participant');
        IF @spRoleId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM __mj.UserRole WHERE UserID = @uid AND RoleID = @spRoleId)
          INSERT INTO __mj.UserRole (UserID, RoleID) VALUES (@uid, @spRoleId);
      `);
    await ensureUser(pool, {
      id: 'C1A10001-D0B0-4E5F-8A10-1CF000000011',
      name: 'Catarina Silva', firstName: 'Catarina', lastName: 'Silva', email: 'catarina.silva@morecheese.org',
    });

    // 2. Seed 3 parent Collaboration Spaces + CommunitySpace IsA subtypes
    const spaces = [
      {
        id: IDS.SPACE_FORUM,
        name: 'ICF Cheesemakers Forum',
        desc: 'Global peer network for International Cheese Federation creameries, cheesemakers, and dairy scientists sharing starter-culture Q&A, cave-aging practice, and congress proposals.',
        slug: 'icf-cheesemakers-forum',
        kind: 'Association Wide',
        anon: 'Full Read',
        cadence: 'Daily Digest',
        welcome: 'Welcome to the International Cheese Federation Cheesemakers Forum — ask starter-culture questions, exchange cave-aging notes, and shape the 2027 World Cheese Congress.',
      },
      {
        id: IDS.SPACE_CAVE_GUILD,
        name: 'Master Affineur & Cave Science Guild',
        desc: 'Dedicated practice guild for cave microclimate engineering, natural spruce shelving hygiene, rind flora ecology, and live master affineur AMAs.',
        slug: 'master-affineur-cave-science-guild',
        kind: 'Special Interest Group',
        anon: 'Teaser Only',
        cadence: 'Weekly Digest',
        welcome: 'Explore cave humidity governance, indigenous Geotrichum & Brevibacterium management, and co-authored affinage playbooks.',
      },
      {
        id: IDS.SPACE_JUDGES,
        name: 'World Cheese Awards Judges Council',
        desc: 'Private Team-band council for ICF accredited sensory judges reviewing blind-tasting calibration anomalies and PDO authenticity protocols.',
        slug: 'world-cheese-awards-judges-council',
        kind: 'Working Group',
        anon: 'None',
        cadence: 'Highlights Only',
        welcome: 'Confidential judging panel deliberations and sensory calibration case rounds (Team band restricted).',
      },
    ];

    for (const s of spaces) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCollaboration.Space WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCollaboration.Space
          (ID, SpaceTypeID, Name, Description, OwnerID, InheritsMembership, AgentRetrieval, StartedAt, __mj_CreatedAt, __mj_UpdatedAt, AllowParentAssignees)
         VALUES (@id, @stype, @name, @desc, @owner, 0, 'Included', SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET(), 1)`,
        `UPDATE __mj_BizAppsCollaboration.Space SET Name = @name, Description = @desc, OwnerID = @owner, __mj_UpdatedAt = SYSDATETIMEOFFSET() WHERE ID = @id`,
        { id: s.id, stype: COLLAB.SPACE_TYPE_COMMUNITY, name: s.name, desc: s.desc, owner: claireId },
      );

      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.CommunitySpace WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCommunity.CommunitySpace
          (ID, Slug, CommunityKind, AnonymousReadMode, AskFirstEnabled, DefaultDigestCadence, WelcomeMarkdown)
         VALUES (@id, @slug, @kind, @anon, 1, @cadence, @welcome)`,
        `UPDATE __mj_BizAppsCommunity.CommunitySpace SET CommunityKind = @kind, AnonymousReadMode = @anon, DefaultDigestCadence = @cadence, WelcomeMarkdown = @welcome WHERE ID = @id`,
        { id: s.id, slug: s.slug, kind: s.kind, anon: s.anon, cadence: s.cadence, welcome: s.welcome },
      );
    }

    // 3. Seed SpaceMember rows (strictly controls native RecordAccessGrant / PrincipalGroupMember RLS!)
    //    - Claire Dubois: Owner (Team band) in all 3 spaces
    //    - Bianca Fonseca: Member (Shared band) in Spaces 1 & 2 ONLY (excluded from Judges Council Team space!)
    //    - Marco, Haruto, Astrid, Henri: Members (Shared band) in Spaces 1 & 2
    //    - Catarina Silva: intentionally NO SpaceMember rows (unaffiliated RLS test persona)
    const spaceMembers = [
      // Space 1: ICF Cheesemakers Forum
      { id: makeUuid('80AA0010', 1), space: IDS.SPACE_FORUM, user: claireId, role: COLLAB.ROLE_OWNER, band: 'Team' },
      { id: makeUuid('80AA0010', 2), space: IDS.SPACE_FORUM, user: biancaId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      { id: makeUuid('80AA0010', 3), space: IDS.SPACE_FORUM, user: marcoId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      { id: makeUuid('80AA0010', 4), space: IDS.SPACE_FORUM, user: harutoId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      { id: makeUuid('80AA0010', 5), space: IDS.SPACE_FORUM, user: astridId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      { id: makeUuid('80AA0010', 6), space: IDS.SPACE_FORUM, user: henriId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      { id: makeUuid('80AA0010', 14), space: IDS.SPACE_FORUM, user: elenaId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      // Space 2: Master Affineur & Cave Science Guild
      { id: makeUuid('80AA0010', 7), space: IDS.SPACE_CAVE_GUILD, user: claireId, role: COLLAB.ROLE_OWNER, band: 'Team' },
      { id: makeUuid('80AA0010', 8), space: IDS.SPACE_CAVE_GUILD, user: biancaId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      { id: makeUuid('80AA0010', 9), space: IDS.SPACE_CAVE_GUILD, user: marcoId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      { id: makeUuid('80AA0010', 10), space: IDS.SPACE_CAVE_GUILD, user: astridId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      { id: makeUuid('80AA0010', 11), space: IDS.SPACE_CAVE_GUILD, user: henriId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      { id: makeUuid('80AA0010', 15), space: IDS.SPACE_CAVE_GUILD, user: elenaId, role: COLLAB.ROLE_MEMBER, band: 'Shared' },
      // Space 3: World Cheese Awards Judges Council (Team band ONLY — Claire & Haruto; Bianca/Catarina excluded!)
      { id: makeUuid('80AA0010', 12), space: IDS.SPACE_JUDGES, user: claireId, role: COLLAB.ROLE_OWNER, band: 'Team' },
      { id: makeUuid('80AA0010', 13), space: IDS.SPACE_JUDGES, user: harutoId, role: COLLAB.ROLE_MEMBER, band: 'Team' },
    ];
    for (const sm of spaceMembers) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCollaboration.SpaceMember WHERE SpaceID = @space AND UserID = @user',
        `INSERT INTO __mj_BizAppsCollaboration.SpaceMember (ID, SpaceID, UserID, SpaceRoleTypeID, Band, Status)
         VALUES (@id, @space, @user, @role, @band, 'Active')`,
        `UPDATE __mj_BizAppsCollaboration.SpaceMember SET SpaceRoleTypeID = @role, Band = @band, Status = 'Active' WHERE SpaceID = @space AND UserID = @user`,
        sm,
      );
    }

    // 4. Seed 7 Forums across all 6 ForumTypes
    const forums = [
      { id: IDS.FORUM_CAVE_TALK, space: IDS.SPACE_FORUM, ftype: FORUM_TYPE.GENERAL, slug: 'cave-aging-and-affinage-discussions', name: 'Cave Aging & Affinage Discussions', desc: 'Share maturation logs, spruce board maintenance techniques, and seasonal pasture milk observations.', icon: 'fa-solid fa-temperature-half', color: '#2563EB', band: 'Shared', policy: 'Open', seq: 10 },
      { id: IDS.FORUM_STARTER_QA, space: IDS.SPACE_FORUM, ftype: FORUM_TYPE.QA, slug: 'starter-culture-and-fermentation-qa', name: 'Starter-Culture & Fermentation Q&A', desc: 'Peer-reviewed technical Q&A with AI epistemic grading and Canon Verified guidance.', icon: 'fa-solid fa-flask', color: '#059669', band: 'Shared', policy: 'Open', seq: 20 },
      { id: IDS.FORUM_CONGRESS_IDEAS, space: IDS.SPACE_FORUM, ftype: FORUM_TYPE.IDEATION, slug: '2027-world-cheese-congress-ideas', name: '2027 World Cheese Congress Ideas', desc: 'Allocate your 100-point quadratic voice wallet (Cost = Votes^2) to shape 2027 Congress workshops and lab standards.', icon: 'fa-solid fa-lightbulb', color: '#D97706', band: 'Shared', policy: 'Open', seq: 30 },
      { id: IDS.FORUM_PLAYBOOKS, space: IDS.SPACE_CAVE_GUILD, ftype: FORUM_TYPE.PLAYBOOKS, slug: 'cave-microclimate-and-export-playbooks', name: 'Cave Microclimate & Export Playbooks', desc: 'Living co-authored technical SOPs for raw-milk aging caves and international cold-chain logistics.', icon: 'fa-solid fa-book-open', color: '#7C3AED', band: 'Shared', policy: 'Open', seq: 10 },
      { id: IDS.FORUM_AMA, space: IDS.SPACE_CAVE_GUILD, ftype: FORUM_TYPE.LIVE_AMA, slug: 'master-affineur-live-amas', name: 'Master Affineur Live AMAs', desc: 'Scheduled live Q&A sessions with veteran ICF Master Affineurs and dairy microbiologists.', icon: 'fa-solid fa-microphone-lines', color: '#0891B2', band: 'Shared', policy: 'Open', seq: 20 },
      { id: IDS.FORUM_JUDGES_CASES, space: IDS.SPACE_JUDGES, ftype: FORUM_TYPE.CASE_ROUNDS, slug: 'sensory-judge-case-rounds', name: 'Sensory Judge Case Rounds', desc: 'Confidential Situation/Action/Outcome reviews of blind-tasting calibration anomalies.', icon: 'fa-solid fa-scale-balanced', color: '#DC2626', band: 'Team', policy: 'Moderated', seq: 10 },
      { id: IDS.FORUM_JUDGES_QA, space: IDS.SPACE_JUDGES, ftype: FORUM_TYPE.QA, slug: 'judges-protocol-qa', name: 'Judges Protocol Q&A', desc: 'Team-only Q&A for World Cheese Awards panel scoring disputes and PDO verification.', icon: 'fa-solid fa-gavel', color: '#991B1B', band: 'Team', policy: 'Open', seq: 20 },
    ];
    for (const f of forums) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.Forum WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCommunity.Forum
          (ID, SpaceID, ForumTypeID, Slug, Name, Description, Icon, ColorHex, VisibilityBand, InheritsSpaceMembers, PostingPolicy, Sequence, Status)
         VALUES (@id, @space, @ftype, @slug, @name, @desc, @icon, @color, @band, 1, @policy, @seq, 'Active')`,
        `UPDATE __mj_BizAppsCommunity.Forum SET Name = @name, Description = @desc, VisibilityBand = @band, Status = 'Active' WHERE ID = @id`,
        f,
      );
    }

    // Ideation Campaign IsA subtype for 2027 World Cheese Congress Ideas
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumIdeaCampaign WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumIdeaCampaign (ID, DefaultBudgetPoints, AllocationMode, MaxPointsPerIdea, SubmissionsCloseAt, VotingClosesAt)
       VALUES (@id, 100, 'Quadratic', 49, DATEADD(DAY, 45, SYSDATETIMEOFFSET()), DATEADD(DAY, 60, SYSDATETIMEOFFSET()))`,
      `UPDATE __mj_BizAppsCommunity.ForumIdeaCampaign SET DefaultBudgetPoints = 100, AllocationMode = 'Quadratic', MaxPointsPerIdea = 49 WHERE ID = @id`,
      { id: IDS.FORUM_CONGRESS_IDEAS },
    );

    // Update DefaultForumID on Space 1
    await pool.request()
      .input('space', IDS.SPACE_FORUM).input('forum', IDS.FORUM_CAVE_TALK)
      .query('UPDATE __mj_BizAppsCommunity.CommunitySpace SET DefaultForumID = @forum WHERE ID = @space');

    // 5. ForumMember explicit roles (Claire as Forum Admin, Henri as Expert Reviewer)
    const forumRoles = [
      { id: makeUuid('80AA0012', 1), forum: IDS.FORUM_CAVE_TALK, user: claireId, role: FORUM_ROLE.ADMIN },
      { id: makeUuid('80AA0012', 2), forum: IDS.FORUM_STARTER_QA, user: claireId, role: FORUM_ROLE.ADMIN },
      { id: makeUuid('80AA0012', 3), forum: IDS.FORUM_STARTER_QA, user: henriId, role: FORUM_ROLE.EXPERT },
      { id: makeUuid('80AA0012', 4), forum: IDS.FORUM_STARTER_QA, user: marcoId, role: FORUM_ROLE.EXPERT },
      { id: makeUuid('80AA0012', 5), forum: IDS.FORUM_CONGRESS_IDEAS, user: claireId, role: FORUM_ROLE.ADMIN },
      { id: makeUuid('80AA0012', 6), forum: IDS.FORUM_JUDGES_CASES, user: claireId, role: FORUM_ROLE.ADMIN },
    ];
    for (const fr of forumRoles) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumMember WHERE ForumID = @forum AND UserID = @user',
        `INSERT INTO __mj_BizAppsCommunity.ForumMember (ID, ForumID, UserID, ForumRoleTypeID, Status) VALUES (@id, @forum, @user, @role, 'Active')`,
        `UPDATE __mj_BizAppsCommunity.ForumMember SET ForumRoleTypeID = @role, Status = 'Active' WHERE ForumID = @forum AND UserID = @user`,
        fr,
      );
    }

    // 6. Seed Official Topic Tags
    const tags = [
      { id: IDS.TAG_STARTER, space: IDS.SPACE_FORUM, slug: 'starter-cultures', name: 'Starter Cultures', desc: 'Thermophilic, mesophilic, and indigenous whey starters.', color: '#059669', count: 4 },
      { id: IDS.TAG_CAVE, space: IDS.SPACE_FORUM, slug: 'cave-aging', name: 'Cave Aging', desc: 'Relative humidity, spruce shelving, and natural rind maturation.', color: '#2563EB', count: 5 },
      { id: IDS.TAG_RAW_MILK, space: IDS.SPACE_FORUM, slug: 'raw-milk-safety', name: 'Raw-Milk Safety', desc: 'Microbiological testing, 60-day aging, and HACCP protocols.', color: '#0D9488', count: 3 },
      { id: IDS.TAG_SENSORY, space: IDS.SPACE_FORUM, slug: 'sensory-judging', name: 'Sensory Judging', desc: 'Defect calibration, tasting wheels, and panel scoring.', color: '#7C3AED', count: 2 },
      { id: IDS.TAG_CONGRESS, space: IDS.SPACE_FORUM, slug: 'world-cheese-congress', name: '2027 Congress', desc: 'Proposals and workshops for the 2027 World Cheese Congress.', color: '#D97706', count: 3 },
      { id: IDS.TAG_COLD_CHAIN, space: IDS.SPACE_CAVE_GUILD, slug: 'cold-chain-export', name: 'Cold-Chain Export', desc: '2C-6C export freight and parchment wrap moisture balance.', color: '#0284C7', count: 2 },
      { id: IDS.TAG_JUDGING, space: IDS.SPACE_JUDGES, slug: 'blind-panel-calibration', name: 'Blind Panel Calibration', desc: 'Confidential judge scoring reviews and tie-breakers.', color: '#DC2626', count: 2 },
    ];
    for (const t of tags) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumTopicTag WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCommunity.ForumTopicTag (ID, SpaceID, Slug, Name, Description, ColorHex, IsOfficial, PostCount)
         VALUES (@id, @space, @slug, @name, @desc, @color, 1, @count)`,
        `UPDATE __mj_BizAppsCommunity.ForumTopicTag SET Name = @name, Description = @desc, ColorHex = @color, PostCount = @count WHERE ID = @id`,
        t,
      );
    }

    // 7. Discussion Root Post + 3 Replies + Living Thread Synthesis (Cave Aging & Spruce Shelving)
    const caveSynthesis = [
      '### Living Thread Synthesis',
      '- **Consensus protocol:** Keep natural-rind alpine caves at **89%–93% RH** and **10.5°C–11.5°C**; above 95% RH invites mucor ("cat hair") on fresh wheels [1][2].',
      '- **Spruce board care:** Scrub untreated alpine spruce planks with hot 65°C potable water and stiff natural bristles—never chlorine sanitizers, which strip protective native microflora [2].',
      '- **Airflow balance:** Maintain gentle laminar exchange at **0.2–0.3 m/s** so rinds breathe evenly without cracking along wheel edges [3].',
      '',
      '**Open Question:** Should the ICF 2027 Cave Edition publish separate RH targets for washed-rind vs. bloomy-rind rooms?',
    ].join('\n');

    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, AuthorUserID, Title, Slug, BodyMarkdown, SummaryMarkdown, SummaryGeneratedAt, SummaryReplyWatermark, VisibilityBand, Status, IsPinned, IsFeatured, ReplyCount, ParticipantCount, ReactionScore, ViewCount, LastActivityAt)
       VALUES
        (@id, @forum, @ptype, @author, @title, @slug, @body, @summary, SYSDATETIMEOFFSET(), 3, 'Shared', 'Published', 1, 1, 3, 4, 18, 246, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET Title = @title, BodyMarkdown = @body, SummaryMarkdown = @summary, ReplyCount = 3, ParticipantCount = 4, ReactionScore = 18, ViewCount = 246 WHERE ID = @id`,
      {
        id: IDS.POST_DISC_CAVE,
        forum: IDS.FORUM_CAVE_TALK,
        ptype: POST_TYPE.DISCUSSION,
        author: biancaId,
        title: 'Preventing Winter Rind Cracking on 18-Month Alpine Wheels at 91% RH',
        slug: 'preventing-winter-rind-cracking-alpine-wheels',
        body: 'At **Val d\'Isère Alpine Creamery**, our upper maturation cave holds a steady **91.4% RH** and **11.2°C** all summer, but when winter outside air drops below -8°C our fresh make-room intake dries the front racks. How are fellow affineurs balancing airflow velocity and untreated spruce plank hydration during winter months without triggering mucor overgrowth?',
        summary: caveSynthesis,
      },
    );

    const caveReplies = [
      {
        id: IDS.POST_DISC_CAVE_R1,
        author: henriId,
        body: 'We solved winter edge-cracking in Savoie by pre-tempering intake air through a limestone mist plenum and keeping laminar velocity strictly under **0.25 m/s** across the front racks. Above 95% RH you invite mucor, so aim for **90%–93% RH** with uniform gentle circulation.',
      },
      {
        id: IDS.POST_DISC_CAVE_R2,
        author: marcoId,
        body: 'Seconding Henri on plank care: never wash untreated alpine spruce boards with chlorine or quaternary sanitizers. Hot **65°C potable water** scrubbing plus 24-hour sun-air drying preserves the beneficial native biofilm that outcompetes unwanted molds.',
      },
      {
        id: IDS.POST_DISC_CAVE_R3,
        author: astridId,
        body: 'At Somerset Cheddar Guild we also rotate wheels from the back humid zone to the front racks every 14 days during January–February and log 15-minute hygrometer telemetry directly into our ICF cave stewardship audit folder.',
      },
    ];
    for (const r of caveReplies) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCommunity.ForumPost
          (ID, ForumID, PostTypeID, RootPostID, ParentPostID, ReplyDepth, AuthorUserID, BodyMarkdown, VisibilityBand, Status, ReactionScore, LastActivityAt)
         VALUES (@id, @forum, @ptype, @root, @root, 1, @author, @body, 'Shared', 'Published', 6, SYSDATETIMEOFFSET())`,
        `UPDATE __mj_BizAppsCommunity.ForumPost SET BodyMarkdown = @body WHERE ID = @id`,
        { id: r.id, forum: IDS.FORUM_CAVE_TALK, ptype: POST_TYPE.REPLY, root: IDS.POST_DISC_CAVE, author: r.author, body: r.body },
      );
    }

    // 8. Question 1 + Canon Verified Answer (`0.960` AI confidence) — Starter Cultures
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, AuthorUserID, Title, Slug, BodyMarkdown, SummaryMarkdown, SummaryGeneratedAt, SummaryReplyWatermark, VisibilityBand, Status, IsFeatured, ReplyCount, ParticipantCount, ReactionScore, ViewCount, LastActivityAt)
       VALUES
        (@id, @forum, @ptype, @author, @title, @slug, @body, @summary, SYSDATETIMEOFFSET(), 2, 'Shared', 'Answered', 1, 2, 3, 24, 389, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET Title = @title, BodyMarkdown = @body, SummaryMarkdown = @summary, Status = 'Answered', ReplyCount = 2, ReactionScore = 24 WHERE ID = @id`,
      {
        id: IDS.POST_QA_STARTER,
        forum: IDS.FORUM_STARTER_QA,
        ptype: POST_TYPE.QUESTION,
        author: marcoId,
        title: 'How do you stabilize indigenous whey starter pH during spring pasture transitions?',
        slug: 'stabilize-indigenous-whey-starter-ph-spring-pasture',
        body: 'Every April when herds transition from winter alpine hay to lush spring grass, our natural thermophilic whey starter (`sieroinnesto`) drifts 0.15 pH slower at 42°C incubation, delaying curd cut by 25 minutes. What is the canonical ICF-recommended propagation curve to stabilize *Lactobacillus helveticus* / *Streptococcus thermophilus* balance without switching to commercial DVI packets?',
        summary: '### Canon Summary\nIncubate whey starter at **43.5°C for 16–18 hours** targeting final titratable acidity of **30°SH (pH 4.25–4.35)**, pair with a 15-minute milk pre-ripening hold at 34°C, and maintain a frozen 7-day mother-whey backup for phage resilience [1].',
      },
    );
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumQuestionPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumQuestionPost (ID, BountyPoints, DeflectionCount) VALUES (@id, 50, 19)`,
      `UPDATE __mj_BizAppsCommunity.ForumQuestionPost SET BountyPoints = 50, DeflectionCount = 19 WHERE ID = @id`,
      { id: IDS.POST_QA_STARTER },
    );

    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, RootPostID, ParentPostID, ReplyDepth, AuthorUserID, BodyMarkdown, VisibilityBand, Status, ReactionScore, LastActivityAt)
       VALUES (@id, @forum, @ptype, @root, @root, 1, @author, @body, 'Shared', 'Published', 19, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET BodyMarkdown = @body WHERE ID = @id`,
      {
        id: IDS.POST_QA_STARTER_ANS1,
        forum: IDS.FORUM_STARTER_QA,
        ptype: POST_TYPE.ANSWER,
        root: IDS.POST_QA_STARTER,
        author: henriId,
        body: 'Keep your whey incubation tightly held at **43.5°C** (not 42°C) for **16–18 hours** until titratable acidity hits **30°SH (pH 4.25–4.35)**—that 1.5°C bump favors *L. helveticus* over slower mesophilic drift during lush spring grazing. Add a **15-minute pre-ripening hold at 34°C** before renneting, and keep a 7-day frozen mother-whey archive from late March so you can re-seed immediately if bacteriophage pressure spikes.',
      },
    );
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumAnswerPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumAnswerPost
        (ID, QuestionPostID, IsAcceptedByAuthor, IsVerifiedByModerator, VerifiedByUserID, VerifiedAt, AIEpistemicStatus, AIConfidenceScore, AIRationaleMarkdown)
       VALUES (@id, @qid, 1, 1, @verifier, SYSDATETIMEOFFSET(), 'Canon Verified', 0.960, @rationale)`,
      `UPDATE __mj_BizAppsCommunity.ForumAnswerPost SET IsAcceptedByAuthor = 1, IsVerifiedByModerator = 1, AIEpistemicStatus = 'Canon Verified', AIConfidenceScore = 0.960, AIRationaleMarkdown = @rationale WHERE ID = @id`,
      {
        id: IDS.POST_QA_STARTER_ANS1,
        qid: IDS.POST_QA_STARTER,
        verifier: claireId,
        rationale: 'Corroborated by ICF-STD-104 Thermophilic Whey Starter Microbiology monograph (Section 4.2) and three independent peer alpine creameries.',
      },
    );

    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, RootPostID, ParentPostID, ReplyDepth, AuthorUserID, BodyMarkdown, VisibilityBand, Status, ReactionScore, LastActivityAt)
       VALUES (@id, @forum, @ptype, @root, @root, 1, @author, @body, 'Shared', 'Published', 5, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET BodyMarkdown = @body WHERE ID = @id`,
      {
        id: IDS.POST_QA_STARTER_ANS2,
        forum: IDS.FORUM_STARTER_QA,
        ptype: POST_TYPE.ANSWER,
        root: IDS.POST_QA_STARTER,
        author: harutoId,
        body: 'In Hokkaido spring pasture transitions we also bump inoculum volume by **+0.2% (from 1.8% to 2.0%)** for the first two weeks of May while logging vat pH every 30 minutes.',
      },
    );
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumAnswerPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumAnswerPost
        (ID, QuestionPostID, IsAcceptedByAuthor, IsVerifiedByModerator, AIEpistemicStatus, AIConfidenceScore, AIRationaleMarkdown)
       VALUES (@id, @qid, 0, 0, 'Novel Insight', 0.810, @rationale)`,
      `UPDATE __mj_BizAppsCommunity.ForumAnswerPost SET AIEpistemicStatus = 'Novel Insight', AIConfidenceScore = 0.810 WHERE ID = @id`,
      {
        id: IDS.POST_QA_STARTER_ANS2,
        qid: IDS.POST_QA_STARTER,
        rationale: 'Useful regional field adjustment; complements primary 43.5C incubation protocol.',
      },
    );

    await pool.request()
      .input('qid', IDS.POST_QA_STARTER).input('aid', IDS.POST_QA_STARTER_ANS1)
      .query('UPDATE __mj_BizAppsCommunity.ForumQuestionPost SET AcceptedAnswerPostID = @aid, AICanonAnswerPostID = @aid, ResolvedAt = SYSDATETIMEOFFSET() WHERE ID = @qid');

    // 9. Question 2 + Canon Verified Answer (`0.940`) — Washed-Rind Brine Salinity
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, AuthorUserID, Title, Slug, BodyMarkdown, VisibilityBand, Status, ReplyCount, ParticipantCount, ReactionScore, ViewCount, LastActivityAt)
       VALUES
        (@id, @forum, @ptype, @author, @title, @slug, @body, 'Shared', 'Answered', 1, 2, 14, 215, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET Title = @title, BodyMarkdown = @body, Status = 'Answered', ReplyCount = 1 WHERE ID = @id`,
      {
        id: IDS.POST_QA_RIND,
        forum: IDS.FORUM_STARTER_QA,
        ptype: POST_TYPE.QUESTION,
        author: astridId,
        title: 'Target brine salinity and Geotrichum balance for washed-rind mountain wheels?',
        slug: 'target-brine-salinity-geotrichum-washed-rind',
        body: 'We are piloting a semi-soft washed-rind mountain cheese using local apple cider pomace wash. What brine salinity prevents slip-skin while letting *Brevibacterium linens* develop a clean copper-orange rind?',
      },
    );
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumQuestionPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumQuestionPost (ID, BountyPoints, DeflectionCount) VALUES (@id, 25, 11)`,
      null,
      { id: IDS.POST_QA_RIND },
    );
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, RootPostID, ParentPostID, ReplyDepth, AuthorUserID, BodyMarkdown, VisibilityBand, Status, ReactionScore, LastActivityAt)
       VALUES (@id, @forum, @ptype, @root, @root, 1, @author, @body, 'Shared', 'Published', 12, SYSDATETIMEOFFSET())`,
      null,
      {
        id: IDS.POST_QA_RIND_ANS1,
        forum: IDS.FORUM_STARTER_QA,
        ptype: POST_TYPE.ANSWER,
        root: IDS.POST_QA_RIND,
        author: biancaId,
        body: 'Hold your wash brine at **3.5%–4.5% NaCl (w/v)** and allow **Geotrichum candidum** 5 days to neutralize surface pH above **5.6** before starting twice-weekly washes. Going below 3% encourages sticky slip-skin; going above 6% suppresses aromatic *B. linens* pigmentation.',
      },
    );
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumAnswerPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumAnswerPost
        (ID, QuestionPostID, IsAcceptedByAuthor, IsVerifiedByModerator, VerifiedByUserID, VerifiedAt, AIEpistemicStatus, AIConfidenceScore, AIRationaleMarkdown)
       VALUES (@id, @qid, 1, 1, @verifier, SYSDATETIMEOFFSET(), 'Canon Verified', 0.940, @rationale)`,
      null,
      {
        id: IDS.POST_QA_RIND_ANS1,
        qid: IDS.POST_QA_RIND,
        verifier: claireId,
        rationale: 'Aligned with ICF Washed-Rind Affinage Handbook Ch. 7 salinity curve.',
      },
    );
    await pool.request()
      .input('qid', IDS.POST_QA_RIND).input('aid', IDS.POST_QA_RIND_ANS1)
      .query('UPDATE __mj_BizAppsCommunity.ForumQuestionPost SET AcceptedAnswerPostID = @aid, AICanonAnswerPostID = @aid, ResolvedAt = SYSDATETIMEOFFSET() WHERE ID = @qid');

    // 10. 3 Quadratic Ideation Proposals + Real Member Allocations (Cost = Votes^2)
    const ideas = [
      {
        id: IDS.POST_IDEA_1,
        author: biancaId,
        title: 'Open-Source Cave Telemetry Sensor Standard (LoRaWAN RH/CO2 Spec)',
        slug: 'open-source-cave-telemetry-sensor-standard',
        body: 'Publish a royalty-free ICF JSON telemetry schema so small alpine creameries can stream 15-minute cave humidity, temperature, and ammonia readings directly into accreditation portals without proprietary vendor lock-in.',
        status: 'Planned',
        quarter: '2027-Q2',
        rationale: 'Top-voted 2027 Congress engineering standard; backed by 4 creamery delegations.',
        allocs: [
          { id: makeUuid('80AA0020', 1), user: claireId, pts: 36, votes: 6.0, note: 'Unlocks automated MACS cave compliance.' },
          { id: makeUuid('80AA0020', 2), user: biancaId, pts: 25, votes: 5.0, note: 'Immediate win for Val d\'Isere sensors.' },
          { id: makeUuid('80AA0020', 3), user: marcoId, pts: 16, votes: 4.0, note: 'Strong fit for Emilia-Romagna caves.' },
        ],
      },
      {
        id: IDS.POST_IDEA_2,
        author: harutoId,
        title: 'Global Raw-Milk Whey Starter Cryobank & Strain Exchange',
        slug: 'global-raw-milk-whey-starter-cryobank',
        body: 'Establish an ICF-curated regional cryobank preserving endangered heritage lactic acid bacteria strains with metagenomic lineage passports and phage-recovery kits.',
        status: 'Under Consideration',
        quarter: '2027-Q3',
        rationale: 'Under joint review by ICF Microbiology Committee and university dairy labs.',
        allocs: [
          { id: makeUuid('80AA0020', 4), user: claireId, pts: 25, votes: 5.0, note: 'Critical biodiversity safeguard.' },
          { id: makeUuid('80AA0020', 5), user: harutoId, pts: 36, votes: 6.0, note: 'Essential for island & alpine creameries.' },
          { id: makeUuid('80AA0020', 6), user: henriId, pts: 25, votes: 5.0, note: 'Preserves century-old Savoie lineages.' },
        ],
      },
      {
        id: IDS.POST_IDEA_3,
        author: astridId,
        title: 'Cross-Border 2C-6C Cold-Chain Customs Fast-Track Playbook',
        slug: 'cross-border-cold-chain-customs-fast-track',
        body: 'Co-author harmonized veterinary & raw-milk 60-day aging affidavit templates with EU, UK, US, and Japan customs brokers to cut artisan cheese border holds by 60%.',
        status: 'Under Consideration',
        quarter: '2027-Q4',
        rationale: 'High export value for mid-size guild creameries.',
        allocs: [
          { id: makeUuid('80AA0020', 7), user: claireId, pts: 16, votes: 4.0, note: 'Reduces export spoilage risk.' },
          { id: makeUuid('80AA0020', 8), user: astridId, pts: 36, votes: 6.0, note: 'Top request from UK/EU shippers.' },
        ],
      },
    ];

    for (const idea of ideas) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCommunity.ForumPost
          (ID, ForumID, PostTypeID, AuthorUserID, Title, Slug, BodyMarkdown, VisibilityBand, Status, ReactionScore, ViewCount, LastActivityAt)
         VALUES (@id, @forum, @ptype, @author, @title, @slug, @body, 'Shared', 'Published', 15, 190, SYSDATETIMEOFFSET())`,
        `UPDATE __mj_BizAppsCommunity.ForumPost SET Title = @title, BodyMarkdown = @body WHERE ID = @id`,
        { id: idea.id, forum: IDS.FORUM_CONGRESS_IDEAS, ptype: POST_TYPE.IDEA, author: idea.author, title: idea.title, slug: idea.slug, body: idea.body },
      );

      const totalPts = idea.allocs.reduce((s, a) => s + a.pts, 0);
      const totalVotes = idea.allocs.reduce((s, a) => s + a.votes, 0);
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumIdeaPost WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCommunity.ForumIdeaPost
          (ID, IdeaStatus, TotalPointsAllocated, EffectiveQuadraticVotes, UniqueBackerCount, TargetReleaseOrQuarter, StatusRationaleMarkdown)
         VALUES (@id, @status, @pts, @votes, @backers, @quarter, @rationale)`,
        `UPDATE __mj_BizAppsCommunity.ForumIdeaPost SET IdeaStatus = @status, TotalPointsAllocated = @pts, EffectiveQuadraticVotes = @votes, UniqueBackerCount = @backers, TargetReleaseOrQuarter = @quarter, StatusRationaleMarkdown = @rationale WHERE ID = @id`,
        { id: idea.id, status: idea.status, pts: totalPts, votes: totalVotes, backers: idea.allocs.length, quarter: idea.quarter, rationale: idea.rationale },
      );

      for (const a of idea.allocs) {
        await execUpsert(
          pool,
          'SELECT 1 FROM __mj_BizAppsCommunity.ForumIdeaAllocation WHERE IdeaPostID = @idea AND UserID = @user',
          `INSERT INTO __mj_BizAppsCommunity.ForumIdeaAllocation (ID, IdeaPostID, UserID, PointsAllocated, QuadraticVotes, RationaleComment)
           VALUES (@id, @idea, @user, @pts, @votes, @note)`,
          `UPDATE __mj_BizAppsCommunity.ForumIdeaAllocation SET PointsAllocated = @pts, QuadraticVotes = @votes, RationaleComment = @note WHERE IdeaPostID = @idea AND UserID = @user`,
          { id: a.id, idea: idea.id, user: a.user, pts: a.pts, votes: a.votes, note: a.note },
        );
      }
    }

    // 11. Playbook Document Post, Live AMA Post, and Interactive Sensory Quiz Post
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, AuthorUserID, Title, Slug, BodyMarkdown, VisibilityBand, Status, ReactionScore, ViewCount, LastActivityAt)
       VALUES (@id, @forum, @ptype, @author, @title, @slug, @body, 'Shared', 'Published', 21, 312, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET Title = @title, BodyMarkdown = @body WHERE ID = @id`,
      {
        id: IDS.POST_PLAYBOOK_1,
        forum: IDS.FORUM_PLAYBOOKS,
        ptype: POST_TYPE.DOC,
        author: claireId,
        title: 'ICF Living Playbook: 60-Day Raw-Milk Aging & Export Cold-Chain SOP (2026 Edition)',
        slug: 'icf-living-playbook-60-day-raw-milk-export-sop',
        body: 'Co-authored by the Master Affineur & Cave Science Guild. Covers batch lot numbering, 15-minute cave hygrometer logging, ISO-17025 quarterly spruce-plank swab protocols, and 2°C–6°C transoceanic parchment wrap humidity buffers.',
      },
    );

    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, AuthorUserID, Title, Slug, BodyMarkdown, VisibilityBand, Status, ReactionScore, ViewCount, LastActivityAt)
       VALUES (@id, @forum, @ptype, @author, @title, @slug, @body, 'Shared', 'Published', 17, 274, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET Title = @title, BodyMarkdown = @body WHERE ID = @id`,
      {
        id: IDS.POST_AMA_1,
        forum: IDS.FORUM_AMA,
        ptype: POST_TYPE.LIVE_AMA,
        author: henriId,
        title: 'Live AMA: Natural Cave Microclimates & Rind Ecology with Henri Moreau',
        slug: 'live-ama-natural-cave-microclimates-henri-moreau',
        body: 'Join 30-year Savoie Master Affineur **Henri Moreau** for a 60-minute live Q&A on transitioning limestone cellars to precision microclimate governance, rescuing stressed rinds, and mentoring apprentice cheesemakers.',
      },
    );
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumAMAPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumAMAPost (ID, HostUserID, ScheduledStartAt, ScheduledEndAt, QuestionsOpenAt, IsLiveNow)
       VALUES (@id, @host, DATEADD(DAY, 5, SYSDATETIMEOFFSET()), DATEADD(DAY, 5, DATEADD(HOUR, 1, SYSDATETIMEOFFSET())), SYSDATETIMEOFFSET(), 1)`,
      `UPDATE __mj_BizAppsCommunity.ForumAMAPost SET HostUserID = @host, IsLiveNow = 1 WHERE ID = @id`,
      { id: IDS.POST_AMA_1, host: henriId },
    );

    // Interactive Sensory Calibration Quiz + MJ Artifact + ArtifactVersion + 2 Sessions
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, AuthorUserID, Title, Slug, BodyMarkdown, VisibilityBand, Status, ReactionScore, ViewCount, LastActivityAt)
       VALUES (@id, @forum, @ptype, @author, @title, @slug, @body, 'Shared', 'Published', 13, 184, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET Title = @title, BodyMarkdown = @body WHERE ID = @id`,
      {
        id: IDS.POST_INTERACTIVE_1,
        forum: IDS.FORUM_CAVE_TALK,
        ptype: POST_TYPE.INTERACTIVE,
        author: harutoId,
        title: 'Interactive Sensory Calibration Quiz: Identify 6 Alpine Rind & Paste Defects',
        slug: 'interactive-sensory-calibration-quiz-alpine-defects',
        body: 'Test your blind-tasting vocabulary before the 2027 World Cheese Awards — diagnose late-blowing butyric fermentation, bitter peptide accumulation, ammonia rind over-ripening, and calcium lactate crystal blooms.',
      },
    );

    const envRes = await pool.request().query('SELECT TOP 1 ID FROM __mj.Environment ORDER BY IsDefault DESC, __mj_CreatedAt ASC');
    const artTypeRes = await pool.request().query('SELECT TOP 1 ID FROM __mj.ArtifactType ORDER BY __mj_CreatedAt ASC');
    if (envRes.recordset.length > 0 && artTypeRes.recordset.length > 0) {
      const envId = envRes.recordset[0].ID;
      const artTypeId = artTypeRes.recordset[0].ID;
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj.Artifact WHERE ID = @id',
        `INSERT INTO __mj.Artifact (ID, EnvironmentID, Name, Description, TypeID, UserID, __mj_CreatedAt, __mj_UpdatedAt, Visibility)
         VALUES (@id, @env, 'ICF Sensory Calibration Quiz', 'Interactive sensory defect calibration mini-app for ICF cheesemakers and judges.', @atype, @user, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET(), 'Always')`,
        null,
        { id: IDS.ART_QUIZ, env: envId, atype: artTypeId, user: claireId },
      );
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj.ArtifactVersion WHERE ID = @id',
        `INSERT INTO __mj.ArtifactVersion (ID, ArtifactID, VersionNumber, UserID, __mj_CreatedAt, __mj_UpdatedAt, ContentMode, ForceToolsOnly)
         VALUES (@id, @art, 1, @user, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET(), 'Text', 0)`,
        null,
        { id: IDS.ART_QUIZ_VER, art: IDS.ART_QUIZ, user: claireId },
      );
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumInteractivePost WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCommunity.ForumInteractivePost (ID, ComponentArtifactID, PinnedArtifactVersionID, ExperienceKind, ScoringMode, ShowLeaderboard, PlayCount)
         VALUES (@id, @art, @ver, 'Quiz', 'Best Score', 1, 14)`,
        null,
        { id: IDS.POST_INTERACTIVE_1, art: IDS.ART_QUIZ, ver: IDS.ART_QUIZ_VER },
      );
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumInteractiveSession WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCommunity.ForumInteractiveSession (ID, InteractivePostID, ArtifactVersionID, UserID, AttemptNumber, Score, DurationSeconds, Completed, OutcomeSummary)
         VALUES (@id, @post, @ver, @user, 1, 94, 58, 1, 'Identified 6/6 defects including late-blowing Clostridium tyrobutyricum.')`,
        null,
        { id: makeUuid('80AA0025', 1), post: IDS.POST_INTERACTIVE_1, ver: IDS.ART_QUIZ_VER, user: claireId },
      );
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumInteractiveSession WHERE ID = @id',
        `INSERT INTO __mj_BizAppsCommunity.ForumInteractiveSession (ID, InteractivePostID, ArtifactVersionID, UserID, AttemptNumber, Score, DurationSeconds, Completed, OutcomeSummary)
         VALUES (@id, @post, @ver, @user, 1, 98, 49, 1, 'Perfect 6/6 sensory score — ISJ gold-panel benchmark.')`,
        null,
        { id: makeUuid('80AA0025', 2), post: IDS.POST_INTERACTIVE_1, ver: IDS.ART_QUIZ_VER, user: harutoId },
      );
    }

    // 12. Private TEAM-BAND Posts (World Cheese Awards Judges Council — RLS isolated from Bianca & Catarina!)
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, AuthorUserID, Title, Slug, BodyMarkdown, VisibilityBand, Status, ReactionScore, ViewCount, LastActivityAt)
       VALUES (@id, @forum, @ptype, @author, @title, @slug, @body, 'Team', 'Published', 5, 22, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET Title = @title, BodyMarkdown = @body, VisibilityBand = 'Team' WHERE ID = @id`,
      {
        id: IDS.POST_JUDGES_CASE,
        forum: IDS.FORUM_JUDGES_CASES,
        ptype: POST_TYPE.CASE_REVIEW,
        author: claireId,
        title: 'Confidential Case Round: Blind-Tasting Table 4 Temperature Drift on Alpine Gold Finalists',
        slug: 'confidential-case-round-table-4-temperature-drift',
        body: 'Team-only review of the 2026 semi-final table where alpine finalists warmed to 19°C prior to panel evaluation.',
      },
    );
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumCasePost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumCasePost (ID, SituationMarkdown, ActionTakenMarkdown, OutcomeMarkdown, IsAnonymized)
       VALUES (@id, @sit, @act, @out, 0)`,
      null,
      {
        id: IDS.POST_JUDGES_CASE,
        sit: 'Table 4 received 18-month alpine wedges 35 minutes early, raising core paste temp from 15°C to 19°C and amplifying volatile fatty acids.',
        act: 'Stewards re-plated fresh 15°C blind-coded wedges from backup wheels and re-scored all 6 finalists under observer supervision.',
        out: 'Inter-judge score variance fell from 4.8 points to 1.1 points; new 15-minute plating SLA adopted for 2027 World Cheese Awards.',
      },
    );

    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumPost
        (ID, ForumID, PostTypeID, AuthorUserID, Title, Slug, BodyMarkdown, VisibilityBand, Status, ReactionScore, ViewCount, LastActivityAt)
       VALUES (@id, @forum, @ptype, @author, @title, @slug, @body, 'Team', 'Published', 4, 18, SYSDATETIMEOFFSET())`,
      `UPDATE __mj_BizAppsCommunity.ForumPost SET Title = @title, BodyMarkdown = @body, VisibilityBand = 'Team' WHERE ID = @id`,
      {
        id: IDS.POST_JUDGES_QA,
        forum: IDS.FORUM_JUDGES_QA,
        ptype: POST_TYPE.QUESTION,
        author: harutoId,
        title: 'Confidential Protocol: Tie-Breaker Weighting When Two PDO Alpine Wheels Score 96.5?',
        slug: 'confidential-protocol-tie-breaker-pdo-alpine',
        body: 'When two Super Gold PDO alpine finalists tie at 96.5/100 across six sensory judges, does Rind Integrity or Paste Texture complexity carry the tie-breaker under 2026 rules?',
      },
    );
    await execUpsert(
      pool,
      'SELECT 1 FROM __mj_BizAppsCommunity.ForumQuestionPost WHERE ID = @id',
      `INSERT INTO __mj_BizAppsCommunity.ForumQuestionPost (ID, BountyPoints, DeflectionCount) VALUES (@id, 0, 2)`,
      null,
      { id: IDS.POST_JUDGES_QA },
    );

    // 13. Post Tags, Reactions & CommunityMemberProfiles
    const postTags = [
      { id: makeUuid('80AA0030', 1), post: IDS.POST_DISC_CAVE, tag: IDS.TAG_CAVE },
      { id: makeUuid('80AA0030', 2), post: IDS.POST_DISC_CAVE, tag: IDS.TAG_RAW_MILK },
      { id: makeUuid('80AA0030', 3), post: IDS.POST_QA_STARTER, tag: IDS.TAG_STARTER },
      { id: makeUuid('80AA0030', 4), post: IDS.POST_QA_STARTER, tag: IDS.TAG_RAW_MILK },
      { id: makeUuid('80AA0030', 5), post: IDS.POST_QA_RIND, tag: IDS.TAG_CAVE },
      { id: makeUuid('80AA0030', 6), post: IDS.POST_IDEA_1, tag: IDS.TAG_CONGRESS },
      { id: makeUuid('80AA0030', 7), post: IDS.POST_IDEA_1, tag: IDS.TAG_CAVE },
      { id: makeUuid('80AA0030', 8), post: IDS.POST_IDEA_2, tag: IDS.TAG_STARTER },
      { id: makeUuid('80AA0030', 9), post: IDS.POST_IDEA_3, tag: IDS.TAG_CONGRESS },
      { id: makeUuid('80AA0030', 10), post: IDS.POST_PLAYBOOK_1, tag: IDS.TAG_COLD_CHAIN },
      { id: makeUuid('80AA0030', 11), post: IDS.POST_INTERACTIVE_1, tag: IDS.TAG_SENSORY },
      { id: makeUuid('80AA0030', 12), post: IDS.POST_JUDGES_CASE, tag: IDS.TAG_JUDGING },
    ];
    for (const pt of postTags) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumPostTag WHERE PostID = @post AND TopicTagID = @tag',
        `INSERT INTO __mj_BizAppsCommunity.ForumPostTag (ID, PostID, TopicTagID, AssignedByAI) VALUES (@id, @post, @tag, 0)`,
        null,
        pt,
      );
    }

    const reactions = [
      { id: makeUuid('80AA0035', 1), post: IDS.POST_DISC_CAVE, user: claireId, kind: 'Upvote' },
      { id: makeUuid('80AA0035', 2), post: IDS.POST_QA_STARTER_ANS1, user: claireId, kind: 'Helpful' },
      { id: makeUuid('80AA0035', 3), post: IDS.POST_QA_STARTER_ANS1, user: marcoId, kind: 'Helpful' },
      { id: makeUuid('80AA0035', 4), post: IDS.POST_IDEA_1, user: claireId, kind: 'Insightful' },
      { id: makeUuid('80AA0035', 5), post: IDS.POST_AMA_1, user: biancaId, kind: 'Upvote' },
    ];
    for (const rx of reactions) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.ForumPostReaction WHERE PostID = @post AND UserID = @user AND ReactionKind = @kind',
        `INSERT INTO __mj_BizAppsCommunity.ForumPostReaction (ID, PostID, UserID, ReactionKind, Weight) VALUES (@id, @post, @user, @kind, 1.0)`,
        null,
        rx,
      );
    }

    const profiles = [
      { id: makeUuid('80AA0040', 1), space: IDS.SPACE_FORUM, user: claireId, bio: 'Managing Director, International Cheese Federation — overseeing global standards, cave stewardship, and member peer networks.', tags: '["Cave Governance","Standards","PDO Accreditation"]', helpful: 18, accepted: 5, rep: 540 },
      { id: makeUuid('80AA0040', 2), space: IDS.SPACE_FORUM, user: henriId, bio: 'Master Affineur in Savoie (30+ years). Specialist in natural spruce shelving, raw-milk alpine wheels, and indigenous whey starters.', tags: '["Alpine Caves","Whey Starters","Rind Ecology"]', helpful: 31, accepted: 12, rep: 890 },
      { id: makeUuid('80AA0040', 3), space: IDS.SPACE_FORUM, user: biancaId, bio: 'Head Affineur at Val d\'Isère Alpine Creamery — cave telemetry and washed-rind maturation specialist.', tags: '["Cave Telemetry","Washed Rind","Cold Chain"]', helpful: 14, accepted: 4, rep: 420 },
      { id: makeUuid('80AA0040', 4), space: IDS.SPACE_FORUM, user: marcoId, bio: 'Master Cheesemaker (Emilia-Romagna) focused on cooked-curd thermophilic fermentation and starter microbiology.', tags: '["Starter Cultures","Thermophilic","Raw Milk"]', helpful: 11, accepted: 3, rep: 365 },
      { id: makeUuid('80AA0040', 5), space: IDS.SPACE_FORUM, user: harutoId, bio: 'Senior Sensory Judge & Dairy Technologist (Hokkaido) specializing in blind panel calibration and paste defect diagnosis.', tags: '["Sensory Judging","Defect Diagnosis","Paste Science"]', helpful: 16, accepted: 6, rep: 485 },
      { id: makeUuid('80AA0040', 6), space: IDS.SPACE_CAVE_GUILD, user: claireId, bio: 'Guild Sponsor, ICF Cave Science & Export Standards.', tags: '["Export SOPs","Cave Telemetry"]', helpful: 9, accepted: 2, rep: 280 },
      { id: makeUuid('80AA0040', 7), space: IDS.SPACE_JUDGES, user: claireId, bio: 'Chair, World Cheese Awards Judges Council.', tags: '["Blind Judging","PDO Protocol"]', helpful: 7, accepted: 3, rep: 310 },
    ];
    for (const p of profiles) {
      await execUpsert(
        pool,
        'SELECT 1 FROM __mj_BizAppsCommunity.CommunityMemberProfile WHERE SpaceID = @space AND UserID = @user',
        `INSERT INTO __mj_BizAppsCommunity.CommunityMemberProfile
          (ID, SpaceID, UserID, BioMarkdown, ExpertiseTagsJSON, HelpfulAnswerCount, AcceptedAnswerCount, ReputationScore, DigestCadence, OpenToPeerMentoring)
         VALUES (@id, @space, @user, @bio, @tags, @helpful, @accepted, @rep, 'Weekly Digest', 1)`,
        `UPDATE __mj_BizAppsCommunity.CommunityMemberProfile SET BioMarkdown = @bio, ExpertiseTagsJSON = @tags, HelpfulAnswerCount = @helpful, AcceptedAnswerCount = @accepted, ReputationScore = @rep WHERE SpaceID = @space AND UserID = @user`,
        p,
      );
    }

    console.log('  ✔ Seeded 3 ICF Community Spaces (ICF Cheesemakers Forum, Master Affineur Guild, Judges Council [Team])');
    console.log('  ✔ Seeded 13 SpaceMembers (Claire Owner/Team in all 3; Bianca Shared in 2; Catarina excluded for RLS)');
    console.log('  ✔ Seeded 7 Forums across all 6 ForumTypes + 7 Official Topic Tags');
    console.log('  ✔ Seeded 17 ICF Posts/Replies: Cave Discussion + Living Synthesis, 2 Canon Verified Q&As (0.96/0.94), 3 Quadratic Ideation Proposals (8 allocations), Living Playbook, Live AMA, Interactive Sensory Quiz, and 2 Private Team-Band Judges Posts');
    console.log('  ✔ Seeded 5 Reactions & 7 Member Reputation Profiles\n');
    console.log('=== More Cheese (ICF) BizApps Community Showcase Seed COMPLETE ===\n');
  } finally {
    await pool.close();
  }
}

main().catch((err) => {
  console.error('[Seed] FATAL:', err);
  process.exit(1);
});
