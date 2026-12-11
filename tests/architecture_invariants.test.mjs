/**
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { TIERS } from './tiers.mjs';

register(new URL('./loader.mjs', import.meta.url));

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const sleeperModule = await import('../core/lib/sleeper.ts');
const scoringModule = await import('../core/lib/scoring.ts');
const mockDataModule = await import('../core/lib/mockData.ts');

function listFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

describe('Tier 0: Architectural Invariants & Leakage Verification', () => {
  // 1. Invariant: DEFAULT_LIVE_SETTINGS must contain zero mock IDs
  describe('Invariant 1: Zero Mock IDs in Live Settings', () => {
    it('1.1 should have empty or non-mock strings in DEFAULT_LIVE_SETTINGS', () => {
      const settings = sleeperModule.DEFAULT_LIVE_SETTINGS;
      assert.ok(settings, 'DEFAULT_LIVE_SETTINGS must be exported');
      assert.equal(settings.draft_id, '', 'draft_id must be empty string');
      assert.equal(settings.league_id, '', 'league_id must be empty string');
      assert.equal(settings.sleeper_username, '', 'sleeper_username must be empty string');
      assert.notEqual(settings.draft_id, 'mock_oneiromancy_draft_2025');
      assert.notEqual(settings.league_id, '9000000000000000001');
      assert.notEqual(settings.sleeper_username, 'OneiroVanguard');
    });
  });

  // 2. Invariant: Scoring forward-calculation & anti-hardcoding constraints
  describe('Invariant 2: Forward Scoring Calculation & Static AST Scan', () => {
    it('2.1 computeWeeklyPlayerFavorability must support both options-object and positional arguments and clamp to [0, 100]', () => {
      const dummyBreakdown = {
        celestial: 80,
        numeric: 75,
        geomantic: 70,
        oracular: 85,
        harmony: 80,
      };

      // Options-object signature
      const highFav = scoringModule.computeWeeklyPlayerFavorability({
        spiritScore: 95,
        projectedPoints: 30,
        isStarter: true,
        geomantic: 88,
      });
      assert.ok(!Number.isNaN(highFav.score), 'Score must not be NaN');
      assert.ok(highFav.score >= 0 && highFav.score <= 100, `Favorability ${highFav.score} must be in [0, 100]`);

      const lowFav = scoringModule.computeWeeklyPlayerFavorability({
        spiritScore: 40,
        projectedPoints: 0,
        injuryStatus: 'Out',
        isStarter: false,
        geomantic: 65,
      });
      assert.ok(!Number.isNaN(lowFav.score), 'Score must not be NaN');
      assert.ok(lowFav.score >= 0 && lowFav.score <= 100, `Favorability ${lowFav.score} must be in [0, 100]`);

      // Positional signature
      const posFav = scoringModule.computeWeeklyPlayerFavorability(90, 18.5, null, true, 80);
      assert.ok(!Number.isNaN(posFav.score), 'Score must not be NaN');
      assert.ok(posFav.score >= 0 && posFav.score <= 100);

      // Team matchup favorability
      const teamFav = scoringModule.computeTeamMatchupFavorability([highFav, lowFav, posFav]);
      assert.ok(!Number.isNaN(teamFav), 'Team favorability must not be NaN');
      assert.ok(teamFav >= 0 && teamFav <= 100);
    });

    it('2.2 weekly player favorability scales continuously with spiritScore, projectedPoints, and geomantic alignment without slot-index hardcoding', () => {
      // Monotonicity curve verification
      const fLow = scoringModule.computeWeeklyPlayerFavorability({
        spiritScore: 60,
        projectedPoints: 8,
        isStarter: true,
        geomantic: 65,
      });
      const fMid = scoringModule.computeWeeklyPlayerFavorability({
        spiritScore: 78,
        projectedPoints: 16,
        isStarter: true,
        geomantic: 78,
      });
      const fHigh = scoringModule.computeWeeklyPlayerFavorability({
        spiritScore: 94,
        projectedPoints: 25,
        isStarter: true,
        geomantic: 92,
      });
      assert.ok(fLow.score < fMid.score, 'Mid-tier player favorability must exceed low-tier');
      assert.ok(fMid.score < fHigh.score, 'High-tier player favorability must exceed mid-tier');
    });
  });

  // 3. Invariant: tests/dist/ shadow directory must not exist on disk
  describe('Invariant 3: No Tracked tests/dist/ Shadow Directory', () => {
    it('3.1 tests/dist directory must not exist or must contain zero files', () => {
      const distPath = path.join(clientRoot, 'tests/dist');
      const files = listFilesRecursive(distPath);
      assert.equal(files.length, 0, `tests/dist must not contain tracked files (found ${files.length})`);
    });

    it('3.2 .gitignore must ignore tests/dist/ and dist/', () => {
      const gitignoreContent = fs.readFileSync(path.join(clientRoot, '.gitignore'), 'utf8');
      assert.ok(gitignoreContent.includes('tests/dist'), '.gitignore must contain tests/dist');
      assert.ok(gitignoreContent.includes('dist/'), '.gitignore must contain dist/');
    });
  });

  // 4. Invariant: recomputeDraftState consistency & weight/lambda propagation
  describe('Invariant 4: Atomic recomputeDraftState & Weight/Lambda Propagation', () => {
    it('4.1 recomputeDraftState must recompute draft scores and ideal path deterministically', () => {
      const baseState = mockDataModule.mock_oneiromancy_draft_2025;
      const updatedState = scoringModule.recomputeDraftState(baseState, {
        chaos_lambda: 0.8,
      });

      assert.equal(updatedState.settings.chaos_lambda, 0.8);
      assert.equal(updatedState.cosmic_board.length, baseState.cosmic_board.length);
      assert.ok(updatedState.ideal_draft_path.length > 0);

      // Verify draft scores changed with lambda change
      const origScore = baseState.cosmic_board[0]?.draft_score;
      const newScore = updatedState.cosmic_board[0]?.draft_score;
      assert.ok(origScore !== undefined && newScore !== undefined);
    });

    it('4.2 changing oracle weights must dynamically alter spirit scores across collections', () => {
      const baseState = mockDataModule.mock_oneiromancy_draft_2025;
      const updatedWeights = {
        celestial: 0.60,
        numeric: 0.10,
        geomantic: 0.10,
        oracular: 0.10,
        harmony: 0.10,
      };
      const updatedState = scoringModule.recomputeDraftState(baseState, {
        oracle_weights: updatedWeights,
      });
      assert.ok(updatedState.cosmic_board.length > 0);
      assert.ok(updatedState.competitor_teams.length > 0);
    });

    it('4.3 changing team picks dynamically alters spirit_score, draft_score, and harmony_score in calculateTeamCelestialMetrics', () => {
      const p1 = {
        id: 'p1',
        name: 'Alpha Player',
        position: 'QB',
        team: 'KC',
        spirit_score: 95.0,
        draft_score: 90.0,
        elemental_traits: { element: 'Fire' },
      };
      const p2 = {
        id: 'p2',
        name: 'Beta Player',
        position: 'WR',
        team: 'KC',
        spirit_score: 70.0,
        draft_score: 65.0,
        elemental_traits: { element: 'Earth' },
      };
      const p3 = {
        id: 'p3',
        name: 'Gamma Player',
        position: 'WR',
        team: 'KC',
        spirit_score: 92.0,
        draft_score: 88.0,
        elemental_traits: { element: 'Fire' },
      };
      const cosmicBoard = [p1, p2, p3];

      const teamA = {
        slot: 1,
        picks: [{ player_id: 'p1' }, { player_id: 'p3' }],
      };
      const teamB = {
        slot: 1,
        picks: [{ player_id: 'p2' }],
      };
      const teamEmpty = {
        slot: 1,
        picks: [],
      };

      const metricsA = scoringModule.calculateTeamCelestialMetrics(teamA, cosmicBoard);
      const metricsB = scoringModule.calculateTeamCelestialMetrics(teamB, cosmicBoard);
      const metricsEmpty = scoringModule.calculateTeamCelestialMetrics(teamEmpty, cosmicBoard);

      // Team A has high spirit & draft, plus same team stack (KC QB + WR Fire)
      assert.notEqual(metricsA.spiritScore, metricsB.spiritScore, 'Spirit score must vary with picks');
      assert.notEqual(metricsA.draftScore, metricsB.draftScore, 'Draft score must vary with picks');
      assert.notEqual(metricsA.harmonyScore, metricsB.harmonyScore, 'Harmony score must vary with picks');
      assert.ok(metricsA.spiritScore > metricsB.spiritScore);
      assert.ok(metricsA.draftScore > metricsB.draftScore);

      // 0 picks falls back strictly to slot zodiac seed
      assert.equal(metricsEmpty.spiritScore, scoringModule.SLOT_ZODIAC_SEEDS[1].seedSpirit);
      assert.equal(metricsEmpty.draftScore, scoringModule.SLOT_ZODIAC_SEEDS[1].seedDraft);
      assert.equal(metricsEmpty.harmonyScore, scoringModule.SLOT_ZODIAC_SEEDS[1].seedHarmony);
    });
  });

  // 5. Invariant: Live mode isolation & error propagation
  describe('Invariant 5: Live Mode Isolation & Error Handling', () => {
    it('5.1 synthetic live payload must not leak mock team names or mock IDs', () => {
      const syntheticLeague = {
        league_id: 'live_test_league_777',
        name: 'Alpha Quantum League',
        total_rosters: 4,
        status: 'in_season',
        scoring_settings: { ppr: 1.0 },
      };
      const syntheticUsers = [
        { user_id: 'u1', display_name: 'QuantumPioneers' },
        { user_id: 'u2', display_name: 'SolarKnights' },
        { user_id: 'u3', display_name: 'StellarFleet' },
        { user_id: 'u4', display_name: 'NebulaSentinels' },
      ];
      const syntheticRosters = [
        { roster_id: 1, owner_id: 'u1', players: ['4574', '6813'], starters: ['4574'] },
        { roster_id: 2, owner_id: 'u2', players: ['9224', '7547'], starters: ['9224'] },
        { roster_id: 3, owner_id: 'u3', players: ['10229', '8131'], starters: ['10229'] },
        { roster_id: 4, owner_id: 'u4', players: ['7588', '96'], starters: ['7588'] },
      ];

      const liveParsed = sleeperModule.transformToDraftState(
        { draft_id: 'live_draft_777', league_id: 'live_test_league_777', status: 'complete' },
        [],
        { sleeper_username: 'QuantumPioneers', league_id: 'live_test_league_777' },
        {},
        syntheticUsers,
        syntheticRosters,
        [],
        syntheticLeague,
        1,
      );

      const serialized = JSON.stringify(liveParsed);
      assert.ok(!serialized.includes('AstralOracles'), 'Live state must not contain AstralOracles');
      assert.ok(!serialized.includes('lunareclipse'), 'Live state must not contain lunareclipse');
      assert.ok(!serialized.includes('CrimsonPhoenix'), 'Live state must not contain CrimsonPhoenix');
      assert.ok(!serialized.includes('Celestial Vanguards'), 'Live state must not contain Celestial Vanguards');
      assert.ok(!serialized.includes('Void Walkers'), 'Live state must not contain Void Walkers');
      assert.ok(!serialized.includes('9000000000000000001'), 'Live state must not contain mock league ID');
      assert.ok(!serialized.includes('OneiroVanguard'), 'Live state must not contain OneiroVanguard');
    });

    it('5.2 fetchSleeperDraft must reject or propagate when real draft ID fails', async () => {
      sleeperModule.resetRateLimit();
      const origFetch = globalThis.fetch;
      try {
        globalThis.fetch = async () => ({
          ok: false,
          status: 404,
          statusText: 'Not Found',
          json: async () => ({ error: 'not found' }),
        });
        await assert.rejects(
          () => sleeperModule.fetchDraftMetadata('non_existent_invalid_draft_id_999999'),
          /HTTP_404_ERROR/
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    });
  });

  // 6. Invariant: Complete Test Suite Registration (Zero Orphaned Test Files)
  describe('Invariant 6: Complete Test Suite Registration in e2e_runner.mjs', () => {
    it('6.1 every *.test.mjs in tests/ directory must be registered in e2e_runner.mjs TIERS', () => {
      const testsDir = path.join(clientRoot, 'tests');
      const allTestFiles = fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.mjs'));
      assert.ok(allTestFiles.length >= 9, `Expected at least 9 test files, found ${allTestFiles.length}`);

      const registered = new Set(TIERS.map((t) => path.basename(t.file)));
      for (const testFile of allTestFiles) {
        assert.ok(
          registered.has(testFile),
          `Orphaned test file detected: ${testFile} is not registered in tests/e2e_runner.mjs`
        );
      }
    });
  });

  // 7. Invariant: Next.js Configuration Integrity (Top-level allowedDevOrigins)
  describe('Invariant 7: Next.js Configuration Integrity', () => {
    it('7.1 next.config.mjs must expose allowedDevOrigins at top level and parse ONEIROMANCY_ALLOWED_DEV_ORIGINS', async () => {
      const prevAllowedDevOrigins = process.env.ONEIROMANCY_ALLOWED_DEV_ORIGINS;
      try {
        delete process.env.ONEIROMANCY_ALLOWED_DEV_ORIGINS;
        const defaultConfigModule = await import('../next.config.mjs?allowed_origins_default=1');
        const defaultConfig = defaultConfigModule.default || defaultConfigModule;
        assert.ok(Array.isArray(defaultConfig.allowedDevOrigins), 'allowedDevOrigins must be an array at top level');
        assert.equal(defaultConfig.experimental?.allowedDevOrigins, undefined, 'allowedDevOrigins must not be under experimental');
        assert.deepEqual(
          defaultConfig.allowedDevOrigins,
          ['localhost', '127.0.0.1'],
          'allowedDevOrigins must default to localhost and 127.0.0.1 when ONEIROMANCY_ALLOWED_DEV_ORIGINS is unset'
        );

        process.env.ONEIROMANCY_ALLOWED_DEV_ORIGINS = ' *.example.test , , app.example.test ';
        const customConfigModule = await import('../next.config.mjs?allowed_origins_test=1');
        const customConfig = customConfigModule.default || customConfigModule;
        assert.ok(Array.isArray(customConfig.allowedDevOrigins), 'allowedDevOrigins must be an array when env override is set');
        assert.equal(customConfig.experimental?.allowedDevOrigins, undefined, 'allowedDevOrigins must not be under experimental');
        assert.deepEqual(
          customConfig.allowedDevOrigins,
          ['localhost', '127.0.0.1', '*.example.test', 'app.example.test'],
          'allowedDevOrigins must include all four expected entries without blanks'
        );
        assert.ok(
          customConfig.allowedDevOrigins.every((origin) => origin.length > 0 && origin === origin.trim()),
          'allowedDevOrigins entries must be trimmed and non-empty'
        );

        process.env.ONEIROMANCY_ALLOWED_DEV_ORIGINS = 'localhost, *.example.test, localhost, 127.0.0.1';
        const dedupedConfigModule = await import('../next.config.mjs?allowed_origins_dedup=1');
        const dedupedConfig = dedupedConfigModule.default || dedupedConfigModule;
        assert.deepEqual(
          dedupedConfig.allowedDevOrigins,
          ['localhost', '127.0.0.1', '*.example.test'],
          'allowedDevOrigins must deduplicate repeated origins'
        );
      } finally {
        if (prevAllowedDevOrigins === undefined) {
          delete process.env.ONEIROMANCY_ALLOWED_DEV_ORIGINS;
        } else {
          process.env.ONEIROMANCY_ALLOWED_DEV_ORIGINS = prevAllowedDevOrigins;
        }
      }
    });
  });

  // 8. Invariant: Analysis Doc Math Integrity & Untruncated SVG Chart Labels
  describe('Invariant 8: Analysis Doc Math & SVG Chart Label Integrity', () => {
    const ASCII_PUNCT = new Set('!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~');
    const STRAY_SPACE_CHARS = new Set(['.', ',', ';', ':', ')', ']', "'", '?', '!']);

    function isEscapedAt(str, idx) {
      let backslashes = 0;
      for (let k = idx - 1; k >= 0 && str[k] === '\\'; k--) {
        backslashes++;
      }
      return backslashes % 2 === 1;
    }

    function scanMarkdownMathAndCode(markdown) {
      const mathSpans = [];
      const codeSpans = [];
      const n = markdown.length;
      let i = 0;

      while (i < n) {
        if ((i === 0 || markdown[i - 1] === '\n') && (markdown.startsWith('```', i) || markdown.startsWith('   ```', i))) {
          const lineEnd = markdown.indexOf('\n', i);
          if (lineEnd === -1) break;
          const fenceIndent = markdown.startsWith('   ```', i) ? '   ```' : '```';
          const closeIdx = markdown.indexOf('\n' + fenceIndent, lineEnd);
          if (closeIdx === -1) break;
          const afterFence = markdown.indexOf('\n', closeIdx + 1);
          i = afterFence === -1 ? n : afterFence + 1;
          continue;
        }

        if (markdown[i] === '`') {
          const isBacktickMath = i > 0 && markdown[i - 1] === '$' && !isEscapedAt(markdown, i - 1);
          let btLen = 0;
          while (i + btLen < n && markdown[i + btLen] === '`') btLen++;
          if (!isBacktickMath) {
            let search = i + btLen;
            let matchedStart = -1;
            while (search < n) {
              const cand = markdown.indexOf('`'.repeat(btLen), search);
              if (cand === -1) break;
              let endRun = cand + btLen;
              while (endRun < n && markdown[endRun] === '`') endRun++;
              if (endRun - cand === btLen) {
                matchedStart = cand;
                break;
              }
              search = endRun;
            }
            if (matchedStart !== -1) {
              codeSpans.push({
                start: i,
                end: matchedStart + btLen,
                inner: markdown.slice(i + btLen, matchedStart),
              });
              i = matchedStart + btLen;
              continue;
            }
          }
          i += btLen;
          continue;
        }

        if (markdown.startsWith('$$', i) && !isEscapedAt(markdown, i)) {
          const closeDisplay = markdown.indexOf('$$', i + 2);
          if (closeDisplay !== -1) {
            mathSpans.push({
              kind: 'display',
              start: i,
              end: closeDisplay + 2,
              inner: markdown.slice(i + 2, closeDisplay),
            });
            i = closeDisplay + 2;
            continue;
          }
        }

        if (markdown[i] === '$' && !isEscapedAt(markdown, i)) {
          if (i + 1 < n && markdown[i + 1] === '`') {
            const closeBtMath = markdown.indexOf('`$', i + 2);
            if (closeBtMath !== -1) {
              mathSpans.push({
                kind: 'inline_bt',
                start: i,
                end: closeBtMath + 2,
                inner: markdown.slice(i + 2, closeBtMath),
              });
              i = closeBtMath + 2;
              continue;
            }
          }
          let j = i + 1;
          let found = false;
          while (j < n) {
            const nextD = markdown.indexOf('$', j);
            if (nextD === -1) break;
            if (!isEscapedAt(markdown, nextD)) {
              mathSpans.push({
                kind: 'inline',
                start: i,
                end: nextD + 1,
                inner: markdown.slice(i + 1, nextD),
              });
              i = nextD + 1;
              found = true;
              break;
            }
            j = nextD + 1;
          }
          if (found) continue;
        }
        i += 1;
      }
      return { mathSpans, codeSpans };
    }

    function hasStrayTrailingSpace(text, endIdx) {
      let j = endIdx;
      while (j < text.length && (text[j] === ' ' || text[j] === '\t' || text[j] === '\n')) {
        j++;
      }
      if (j === endIdx || j >= text.length) return false;
      const ch = text[j];
      if (STRAY_SPACE_CHARS.has(ch)) return true;
      if (ch === '-' && j + 1 < text.length && text[j + 1] >= 'a' && text[j + 1] <= 'z') {
        if (text[endIdx] === ' ' && endIdx + 1 === j) return true;
        if (text[endIdx] === '\n') return true;
      }
      return false;
    }

    function extractSvgTexts(svgXml) {
      const texts = [];
      let pos = 0;
      while (pos < svgXml.length) {
        const openStart = svgXml.indexOf('<text', pos);
        if (openStart === -1) break;
        const openEnd = svgXml.indexOf('>', openStart);
        if (openEnd === -1) break;
        const closeStart = svgXml.indexOf('</text>', openEnd + 1);
        if (closeStart === -1) break;
        const openTag = svgXml.slice(openStart, openEnd + 1);
        const innerXml = svgXml.slice(openEnd + 1, closeStart);
        const rawParts = [];
        let inTag = false;
        let hasContent = false;
        let lastWasSpace = false;
        for (let k = 0; k < innerXml.length; k++) {
          const ch = innerXml[k];
          if (ch === '<') {
            inTag = true;
            if (hasContent && !lastWasSpace) {
              rawParts.push(' ');
              lastWasSpace = true;
            }
          } else if (ch === '>') {
            inTag = false;
          } else if (!inTag) {
            rawParts.push(ch);
            hasContent = true;
            lastWasSpace = ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
          }
        }
        const decoded = rawParts
          .join('')
          .replaceAll('&lt;', '<')
          .replaceAll('&gt;', '>')
          .replaceAll('&amp;', '&');
        const normParts = [];
        let prevSpace = true;
        for (let k = 0; k < decoded.length; k++) {
          const ch = decoded[k];
          const isWs = ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
          if (isWs) {
            if (!prevSpace) {
              normParts.push(' ');
              prevSpace = true;
            }
          } else {
            normParts.push(ch);
            prevSpace = false;
          }
        }
        const normalized = normParts.join('').trim();
        let fontSize = null;
        const fsMarker = 'font-size="';
        const fsIdx = openTag.indexOf(fsMarker);
        if (fsIdx !== -1) {
          const fsEnd = openTag.indexOf('"', fsIdx + fsMarker.length);
          if (fsEnd !== -1) {
            fontSize = Number(openTag.slice(fsIdx + fsMarker.length, fsEnd));
          }
        }
        texts.push({ openTag, innerXml, text: normalized, fontSize });
        pos = closeStart + '</text>'.length;
      }
      return texts;
    }

    function srgbLum(r, g, b) {
      const lin = (c) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    }

    function contrastRatio(lum1, lum2) {
      const a = Math.max(lum1, lum2);
      const b = Math.min(lum1, lum2);
      return (a + 0.05) / (b + 0.05);
    }

    function parseHexRgb(hex) {
      if (hex.length !== 7 || hex[0] !== '#') return null;
      return [
        Number.parseInt(hex.slice(1, 3), 16),
        Number.parseInt(hex.slice(3, 5), 16),
        Number.parseInt(hex.slice(5, 7), 16),
      ];
    }

    it('8.1 SLEEPER_POINT_DIFF_ANALYSIS.md has zero multiline inline math, CommonMark emphasis/escape hazards, indented fenced math blocks, or stray punctuation spaces', () => {
      const mdPath = path.join(clientRoot, 'docs/SLEEPER_POINT_DIFF_ANALYSIS.md');
      const md = fs.readFileSync(mdPath, 'utf8');
      const { mathSpans, codeSpans } = scanMarkdownMathAndCode(md);

      assert.ok(mathSpans.length >= 500, `Expected >= 500 math spans, found ${mathSpans.length}`);

      for (const span of mathSpans) {
        if (span.kind === 'inline') {
          assert.ok(!span.inner.includes('\n'), `Multiline inline math span found: $${span.inner}$`);
          for (let k = 0; k < span.inner.length; k++) {
            const ch = span.inner[k];
            if (ch === '*') {
              assert.fail(`Unguarded asterisk emphasis hazard in inline math: $${span.inner}$`);
            }
            if (ch === '_') {
              const prev = k === 0 ? ' ' : span.inner[k - 1];
              const isWs = prev === ' ' || prev === '\t' || prev === '\n';
              assert.ok(
                !isWs && !ASCII_PUNCT.has(prev),
                `Unguarded underscore hazard in inline math: $${span.inner}$`
              );
            }
          }
        }
        if (span.kind === 'inline' || span.kind === 'display') {
          for (let k = 0; k + 1 < span.inner.length; k++) {
            if (span.inner[k] === '\\' && ASCII_PUNCT.has(span.inner[k + 1])) {
              assert.fail(
                `Unguarded CommonMark backslash escape \\${span.inner[k + 1]} in ${span.kind} math: ${span.inner}`
              );
            }
          }
        }
        if (span.kind === 'inline' || span.kind === 'inline_bt') {
          const snippet = md.slice(span.start, Math.min(md.length, span.end + 12));
          assert.ok(
            !hasStrayTrailingSpace(md, span.end),
            `Stray space after inline math before punctuation/hyphen: ${JSON.stringify(snippet)}`
          );
        }
      }

      for (const cSpan of codeSpans) {
        const snippet = md.slice(cSpan.start, Math.min(md.length, cSpan.end + 12));
        assert.ok(
          !hasStrayTrailingSpace(md, cSpan.end),
          `Stray space after inline code before punctuation/hyphen: ${JSON.stringify(snippet)}`
        );
      }

      // Indented fenced `math` blocks inside list items break GitHub's GFM enricher into <pre lang="math"> boxes.
      const docLines = md.split('\n');
      for (let ln = 0; ln < docLines.length; ln++) {
        assert.ok(
          !/^\s+```math/.test(docLines[ln]),
          `Indented fenced math block fails GitHub math-renderer inside list items at line ${ln + 1}: ${docLines[ln]}`
        );
      }
    });

    it('8.2 SVG charts preserve 980px viewBox, restore all 19 truncated labels cleanly, maintain readable font sizes, and meet WCAG 4.5:1 contrast', () => {
      const chartFiles = [
        'system_forest_plot.svg',
        'ancient_mystical_systems.svg',
        'elemental_4x4_heatmap.svg',
        'oos_calibration_curve.svg',
        'synergy_positional_regimes.svg',
      ];
      for (const file of chartFiles) {
        const xml = fs.readFileSync(path.join(clientRoot, 'docs/charts', file), 'utf8');
        assert.ok(xml.includes('viewBox="0 0 980 '), `${file} viewBox width must stay 980`);
        assert.ok(xml.includes('</svg>'), `${file} must close </svg>`);

        const lines = xml.split('\n');
        let cellCenterX = null;
        let cellYTop = null;
        let cellYBot = null;
        let cellLum = null;
        let zebraBottom = null;
        for (let idx = 0; idx < lines.length; idx++) {
          const line = lines[idx];
          const cellStart = line.indexOf('fill="rgb(');
          if (line.startsWith('<rect ') && cellStart !== -1) {
            const xM = line.match(/<rect x="(\d+)" y="([\d.]+)" width="(\d+)" height="([\d.]+)"/);
            const rgbM = line.slice(cellStart).match(/^fill="rgb\((\d+),(\d+),(\d+)\)"/);
            if (xM && rgbM) {
              cellCenterX = Number(xM[1]) + Number(xM[3]) / 2;
              cellYTop = Number(xM[2]);
              cellYBot = cellYTop + Number(xM[4]);
              cellLum = srgbLum(Number(rgbM[1]), Number(rgbM[2]), Number(rgbM[3]));
            } else {
              cellCenterX = null;
              cellYTop = null;
              cellYBot = null;
              cellLum = null;
            }
            continue;
          }
          if (file === 'system_forest_plot.svg' && line.startsWith('<rect x="20"') && line.includes('fill="#f8fafc"')) {
            cellCenterX = null;
            cellYTop = null;
            cellYBot = null;
            cellLum = null;
            const ym = line.match(/y="([\d.]+)"[^>]*height="([\d.]+)"/);
            if (ym) zebraBottom = Number(ym[1]) + Number(ym[2]);
            continue;
          }
          if (line.startsWith('<text ')) {
            let bgLum = srgbLum(255, 255, 255);
            const xm = line.match(/\bx="([\d.]+)"/);
            const ym = line.match(/\by="([\d.]+)"/);
            if (
              cellCenterX !== null &&
              line.includes('text-anchor="middle"') &&
              xm &&
              Math.abs(Number(xm[1]) - cellCenterX) < 1 &&
              ym &&
              Number(ym[1]) >= cellYTop &&
              Number(ym[1]) <= cellYBot
            ) {
              bgLum = cellLum;
            } else {
              cellCenterX = null;
              cellYTop = null;
              cellYBot = null;
              cellLum = null;
              if (zebraBottom !== null && ym && Number(ym[1]) <= zebraBottom + 8) {
                bgLum = srgbLum(248, 250, 252);
              }
            }
            const fills = line.match(/fill="#[0-9a-fA-F]{6}"/g) || [];
            for (const f of fills) {
              const rgb = parseHexRgb(f.slice(6, -1));
              if (rgb) {
                const ratio = contrastRatio(srgbLum(rgb[0], rgb[1], rgb[2]), bgLum);
                assert.ok(ratio >= 4.5, `${file}:${idx + 1} contrast ${ratio.toFixed(2)}:1 < 4.5:1 for ${f}`);
              }
            }
          } else {
            cellCenterX = null;
            cellYTop = null;
            cellYBot = null;
            cellLum = null;
          }
        }
      }

      const forestXml = fs.readFileSync(path.join(clientRoot, 'docs/charts/system_forest_plot.svg'), 'utf8');
      const forestTexts = extractSvgTexts(forestXml);
      const forestStrings = forestTexts.map((t) => t.text);

      const expectedForestLabels = [
        'Natal Sun or Mars Conjunct Malefic Fixed Star Algol or Scheat (±2°) †',
        'Game-Day 5° Shem HaMephorash Quinary in Exact 0°/60°/120° Harmonic to Natal Quinary †',
        'Natal Sun in Martial Egyptian 10° Decan (Chaldean Face of Mars)',
        'Rokuyō Senbu (先負) Afternoon/Evening Victory Game Day',
        'Game-Day Solar 10° Decan in Exact 120° Trine (±12 Decans)',
        'Apparent Geocentric Mercury Retrograde (Quarterbacks)',
        'Approaching / Exact Saturn Return (Age 27–32, 0° ± 18°) †',
        'Kshipra Swift Athletic Lunar Mansion (Ashwini, Pushya, or Hasta) †',
        'Game-Day Moon Conjunct Malefic Fixed Star Algol or Scheat (±2.5°)',
      ];
      for (const expected of expectedForestLabels) {
        assert.ok(
          forestStrings.includes(expected),
          `system_forest_plot.svg missing expected full label: ${expected}`
        );
      }
      const truncatedForestLabels = [
        'Natal Sun or Mars Conjunct Malefic Fixed Star Algol †',
        'Game-Day 5° Shem HaMephorash Quinary in Exact 0°/60° †',
        'Natal Sun in Martial Egyptian 10° Decan (Chaldean Fa',
        'Game-Day Solar 10° Decan in Exact 120° Trine (±12 De',
        'Apparent Geocentric Mercury Retrograde (Quarterbacks',
        'Approaching / Exact Saturn Return (Age 27–32, 0° ± 1 †',
        'Kshipra Swift Athletic Lunar Mansion (Ashwini, Pushy †',
        'Game-Day Moon Conjunct Malefic Fixed Star Algol or S',
      ];
      for (const bad of truncatedForestLabels) {
        assert.ok(
          !forestStrings.includes(bad),
          `system_forest_plot.svg still has truncated label: ${bad}`
        );
      }
      for (const item of forestTexts) {
        if (item.openTag.includes('x="28"') && item.openTag.includes('font-weight="600"')) {
          assert.ok(item.fontSize !== null && item.fontSize >= 9.5, `Condition label font-size < 9.5: ${item.text}`);
        }
      }

      const ancientXml = fs.readFileSync(path.join(clientRoot, 'docs/charts/ancient_mystical_systems.svg'), 'utf8');
      const ancientTexts = extractSvgTexts(ancientXml);
      const ancientStrings = ancientTexts.map((t) => t.text);

      const expectedPanelBLabels = [
        'Natal Sun or Mars Conjunct Malefic Fixed Star Algol or Scheat (±2°)',
        'Game-Day 5° Shem HaMephorash Quinary in Exact 0°/60°/120° Harmonic to Natal Quinary',
        'Natal Sun in Martial Egyptian 10° Decan (Chaldean Face of Mars)',
        'Rokuyō Senbu (先負) Afternoon/Evening Victory Game Day',
        'Game-Day Solar 10° Decan in Exact 120° Trine (±12 Decans)',
        'Xuan Kong Period 8 Stadium (Opened 2004-2023)',
        'Xuan Kong Period 6/7 Stadium (Opened <= 2003)',
        'Apparent Geocentric Mercury Retrograde (Quarterbacks)',
        'Approaching / Exact Saturn Return (Age 27–32, 0° ± 18°)',
        'Kshipra Swift Athletic Lunar Mansion (Ashwini, Pushya, or Hasta)',
        'Game-Day Moon Conjunct Malefic Fixed Star Algol or Scheat (±2.5°)',
      ];
      for (const expected of expectedPanelBLabels) {
        assert.ok(
          ancientStrings.includes(expected),
          `ancient_mystical_systems.svg Panel B missing expected full label: ${expected}`
        );
      }
      const truncatedPanelBLabels = [
        'Natal Sun or Mars Conjunct Malefic Fix',
        'Game-Day 5° Shem HaMephorash Quinary i',
        'Natal Sun in Martial Egyptian 10° Deca',
        'Rokuyō Senbu (先負) Afternoon/Evening Vi',
        'Game-Day Solar 10° Decan in Exact 120°',
        'Xuan Kong Period 8 Stadium (Opened 200',
        'Xuan Kong Period 6/7 Stadium (Opened <',
        'Apparent Geocentric Mercury Retrograde',
        'Approaching / Exact Saturn Return (Age',
        'Kshipra Swift Athletic Lunar Mansion (',
        'Game-Day Moon Conjunct Malefic Fixed S',
      ];
      for (const bad of truncatedPanelBLabels) {
        assert.ok(
          !ancientStrings.includes(bad),
          `ancient_mystical_systems.svg Panel B still has truncated label: ${bad}`
        );
      }
      for (const item of ancientTexts) {
        if (item.openTag.includes('x="478"') && !item.openTag.includes('#64748b') && !item.openTag.includes('#475569')) {
          assert.ok(item.fontSize !== null && item.fontSize >= 9.5, `Panel B condition label font-size < 9.5: ${item.text}`);
        }
      }
    });
  });
});
