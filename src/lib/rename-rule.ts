import { Log, Level } from 'ng2-logger/src';
import { Helpers, Utils } from 'tnp-core/src';
import { _, UtilsString } from 'tnp-core/src';
const log = Log.create('rename-rule', Level.WARN, Level.ERROR);

type Pair = [string, string];
type Options = {
  orgString: string;
  fileName?: string;
  replaceAllPossibilities?: boolean;
  context?: 'auto' | 'class' | 'template';
};

function words(value: string): string[] {
  return (
    value
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function formats(parts: string[]) {
  const title = parts.map(w => w.charAt(0).toUpperCase() + w.slice(1));
  const spaced = parts.join(' ');
  const numbered = spaced
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2');
  return {
    kebab: parts.join('-'),
    camel: parts[0] + title.slice(1).join(''),
    pascal: title.join(''),
    constant: parts.join('_').toUpperCase(),
    snake: parts.join('_'),
    title: title.join(' '),
    upper: spaced.toUpperCase(),
    lower: spaced,
    compact: parts.join(''),
    numbered: numbered.replaceAll(' ', '-'),
  };
}

function escapePattern(value: string) {
  return value.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
}

export class RenameRule {
  static from(input: string): RenameRule[] {
    const rules: RenameRule[] = [];
    let rest = input.trim();

    const unquote = (value: string): string =>
      value
        .trim()
        .replace(/^(["'])(.*?)\1$/s, '$2')
        .trim();

    const error = () => new Error(`Expected "from => to", but got "${input}"`);

    while (rest) {
      // Entire rule wrapped in quotes
      const quotedRule =
        /^(["'])((?:(?!\1).)*?(?:=>|->)(?:(?!\1).)*?)\1(?=\s|$)/s.exec(rest);

      if (quotedRule) {
        const parts = quotedRule[2].split(/=>|->/);

        if (parts.length !== 2) {
          throw error();
        }

        rules.push(new RenameRule(unquote(parts[0]), unquote(parts[1])));
        rest = rest.slice(quotedRule[0].length).trimStart();
        continue;
      }

      // Individually quoted or unquoted values
      const match =
        /^("[^"]*"|'[^']*'|[^'"]+?)\s*(?:=>|->)\s*("[^"]*"|'[^']*'|[^'"]+?)(?=\s+["']|$)/s.exec(
          rest,
        );

      if (!match) {
        throw error();
      }

      const from = unquote(match[1]);
      const to = unquote(match[2]);

      if (!from || !to || /=>|->/.test(from + ' ' + to)) {
        throw error();
      }

      rules.push(new RenameRule(from, to));
      rest = rest.slice(match[0].length).trimStart();
    }

    return rules;
  }

  readonly from: string;

  readonly to: string;

  readonly fromWhiteSpaceReplaced: string;

  readonly toWhiteSpaceReplaced: string;

  private readonly weak: boolean;

  private readonly template: Map<string, string>;

  private readonly code: Map<string, string>;

  private readonly pattern: RegExp;

  constructor(from: string, to: string) {
    this.from = from.trim();
    this.to = to.trim();
    if (!this.from || !this.to)
      throw new Error('Both rename values are required');
    const source = words(this.from);
    const target = words(this.to);
    this.fromWhiteSpaceReplaced = source.join(' ');
    this.toWhiteSpaceReplaced = target.join(' ');
    // Package IDs, paths and other punctuation-sensitive strings are literal.
    const literal =
      !source.length ||
      !target.length ||
      /[^\p{L}\p{N}_\s-]/u.test(this.from + this.to);
    this.weak = !literal && source.length === 1;
    this.template = new Map();
    if (literal) {
      this.template.set(this.from, this.to);
    } else {
      const a = formats(source);
      const b = formats(target);
      for (const key of Object.keys(a) as Array<keyof typeof a>) {
        if (!this.template.has(a[key])) this.template.set(a[key], b[key]);
      }
      if (!this.template.has(this.from)) this.template.set(this.from, this.to);
    }
    this.code = new Map(this.template);
    if (this.weak) this.code.set(source[0], formats(target).camel);
    const alternatives = [...this.template.keys()]
      .sort((a, b) => b.length - a.length)
      .map(key =>
        this.weak && key === source[0]
          ? '(?<![a-zA-Z0-9])' + escapePattern(key)
          : escapePattern(key),
      );
    const pattern = alternatives.join('|');
    this.pattern = new RegExp(
      this.weak ? '(?:' + pattern + ')(?![a-z])' : pattern,
      'g',
    );
  }

  applyTo(value: string): boolean {
    return value.search(this.pattern) !== -1;
  }

  toString = () => this.from + ' => ' + this.to;

  includes(value: string): boolean {
    return [...this.template.values(), ...this.code.values()].includes(value);
  }

  combinationsData(getAll = false): {
    isWeakFrom: boolean;
    combinationsAll?: Pair[];
    combinationsInClass?: Pair[];
    combinationsInTemplate?: Pair[];
  } {
    if (this.weak && !getAll) {
      return {
        isWeakFrom: true,
        combinationsInClass: [...this.code],
        combinationsInTemplate: [...this.template],
      };
    }
    return {
      isWeakFrom: false,
      combinationsAll: [
        ...this.template,
        ...[...this.code].filter(([key, v]) => this.template.get(key) !== v),
      ],
    };
  }

  replaceInString(orgString: string): string {
    return this.replace({ orgString, replaceAllPossibilities: true });
  }

  replace({
    orgString,
    fileName = '',
    replaceAllPossibilities = false,
    context = 'auto',
  }: Options): string {
    if (typeof orgString !== 'string') return orgString;
    if (!this.weak && !replaceAllPossibilities) {
      for (const [key, value] of this.template) {
        if (orgString.includes(key))
          return orgString.replaceAll(key, () => value);
      }
      return orgString;
    }

    // Only single-word sources need context. Keep selectors kebab-case
    // and use camelCase in expressions, bindings and TypeScript identifiers.
    const codeFile = /\.[cm]?[jt]sx?$/i.test(fileName);
    return orgString.replace(this.pattern, (key: string, offset: number) => {
      const fallback = this.template.get(key)!;
      if (this.code.get(key) === fallback) return fallback;
      if (context !== 'auto')
        return context === 'class' ? this.code.get(key)! : fallback;
      const before = orgString.slice(
        orgString.lastIndexOf('\n', offset - 1) + 1,
        offset,
      );
      const after = orgString.slice(
        offset + key.length,
        offset + key.length + 1,
      );
      if (
        /^\.(?:component|directive|service|pipe|module|spec|test|html|scss|css|ts|js)\b/i.test(
          orgString.slice(offset + key.length, offset + key.length + 20),
        )
      )
        return fallback;
      const lineEnd = orgString.indexOf('\n', offset);
      const line =
        before + orgString.slice(offset, lineEnd < 0 ? undefined : lineEnd);
      if (/-$|<\/?$|\bselector\s*:\s*['"]$/.test(before) || after === '-')
        return fallback;
      const expression =
        /{{[^}]*$|[\[(][^\])]*$|[\])]\s*=\s*(?:"[^"]*|'[^']*)$/.test(before);
      const identifier =
        /[A-Z.(]/.test(after) ||
        /\b(?:const|let|var|private|public|protected|readonly)\s+$/.test(
          before,
        );
      return codeFile || expression || identifier || /\binject\s*\(/.test(line)
        ? this.code.get(key)!
        : fallback;
    });
  }
}
