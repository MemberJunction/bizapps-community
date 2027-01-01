// Enforces MemberJunction v6.3+ UI button standard across Angular templates in this repo:
// every `<button ...>` inside `.html` templates and `@Component({ template: ... })` inline
// templates across `packages/Angular/src/` and `packages/AngularWidgets/src/` (excluding
// `generated/`) must carry the `mjButton` directive attribute.
//
// Sandboxed iframe HTML strings (e.g. `srcdoc` helper functions) are outside Angular's
// template compiler and cannot execute directives, so `.ts` scanning inspects only the
// `template` property of `@Component({...})` decorators via the TypeScript AST.
//
//   node scripts/check-raw-buttons.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.turbo', 'generated']);
const TARGET_ROOTS = ['packages/Angular/src', 'packages/AngularWidgets/src'];

function stripHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

function lineNumberAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/**
 * Returns every `<button ...>` opening tag missing `mjButton` inside an Angular template string.
 */
export function findRawButtonViolationsInTemplate(template, file, baseLine = 1) {
  const violations = [];
  const cleaned = stripHtmlComments(template);
  const tagRegex = /<button\b([^>]*)>/gi;
  let match;
  while ((match = tagRegex.exec(cleaned)) !== null) {
    const attrs = match[1] ?? '';
    const hasMjButton = /(?:^|\s)mjButton(?:\s|=|$)/.test(attrs);
    if (!hasMjButton) {
      const line = baseLine + lineNumberAt(cleaned, match.index) - 1;
      const snippet = match[0].replace(/\s+/g, ' ').trim().slice(0, 100);
      violations.push(`${file}:${line}: raw <button> missing mjButton directive — ${snippet}`);
    }
  }
  return violations;
}

function extractInlineTemplateText(expr) {
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    return expr.text;
  }
  if (ts.isTemplateExpression(expr)) {
    let text = expr.head.text;
    for (const span of expr.templateSpans) {
      text += ' ' + span.literal.text;
    }
    return text;
  }
  return null;
}

function resolveTemplateFragments(sourceFile, node) {
  const direct = extractInlineTemplateText(node);
  if (direct !== null) {
    const baseLine = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    return [{ text: direct, baseLine }];
  }
  return [];
}

function collectConstStringTemplates(sourceFile) {
  const map = new Map();
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const text = extractInlineTemplateText(node.initializer);
      if (text !== null) {
        const baseLine =
          sourceFile.getLineAndCharacterOfPosition(node.initializer.getStart(sourceFile)).line + 1;
        map.set(node.name.text, { text, baseLine });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return map;
}

/**
 * Inspects a TypeScript source file for `@Component({ template: ... })` inline templates
 * (including interpolated top-level `const` template fragments like `${WIDGET_HEADER}`) and
 * returns any raw `<button>` tags missing `mjButton`.
 */
export function findRawButtonViolationsInTs(rawSource, file) {
  const violations = [];
  const sourceFile = ts.createSourceFile(file, rawSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const constTemplates = collectConstStringTemplates(sourceFile);
  const checkedConsts = new Set();

  function checkReferencedConst(name) {
    if (checkedConsts.has(name)) return;
    const entry = constTemplates.get(name);
    if (!entry) return;
    checkedConsts.add(name);
    violations.push(...findRawButtonViolationsInTemplate(entry.text, file, entry.baseLine));
  }

  function visit(node) {
    if (ts.isDecorator(node) && ts.isCallExpression(node.expression)) {
      const callee = node.expression.expression;
      if (ts.isIdentifier(callee) && callee.text === 'Component') {
        const arg = node.expression.arguments[0];
        if (arg && ts.isObjectLiteralExpression(arg)) {
          for (const prop of arg.properties) {
            if (
              ts.isPropertyAssignment(prop) &&
              ts.isIdentifier(prop.name) &&
              prop.name.text === 'template'
            ) {
              const init = prop.initializer;
              for (const frag of resolveTemplateFragments(sourceFile, init)) {
                violations.push(...findRawButtonViolationsInTemplate(frag.text, file, frag.baseLine));
              }
              if (ts.isTemplateExpression(init)) {
                for (const span of init.templateSpans) {
                  if (ts.isIdentifier(span.expression)) {
                    checkReferencedConst(span.expression.text);
                  }
                }
              } else if (ts.isIdentifier(init)) {
                checkReferencedConst(init.text);
              }
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return violations;
}

function walk(dir, found) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (SKIPPED_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      walk(full, found);
    } else if (name.endsWith('.html')) {
      found.push(...findRawButtonViolationsInTemplate(readFileSync(full, 'utf8'), full, 1));
    } else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.spec.ts')) {
      found.push(...findRawButtonViolationsInTs(readFileSync(full, 'utf8'), full));
    }
  }
}

export function checkRawButtons(roots = TARGET_ROOTS) {
  const found = [];
  for (const root of roots) walk(root, found);
  return found;
}

if (process.argv[1] && process.argv[1].endsWith('check-raw-buttons.mjs')) {
  const problems = checkRawButtons();
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    console.error(`${problems.length} raw <button> violation(s) found.`);
    process.exit(1);
  }
  console.log('Zero raw <button> elements missing mjButton across Angular/src and AngularWidgets/src templates.');
}
