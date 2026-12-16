import { RenameRule } from './rename-rule';

describe('RenameRule', () => {
  const rule = new RenameRule('my-entity', 'hello-kitty');
  for (const [input, output] of [
    ['my-entity', 'hello-kitty'],
    ['myEntity', 'helloKitty'],
    ['MyEntity', 'HelloKitty'],
    ['my_entity', 'hello_kitty'],
    ['MY_ENTITY', 'HELLO_KITTY'],
    ['My Entity', 'Hello Kitty'],
    ['MY ENTITY', 'HELLO KITTY'],
    ['my entity', 'hello kitty'],
    ['amyentity', 'ahellokitty'],
    ['MyEntityComponent', 'HelloKittyComponent'],
    ['my-entity.component.html', 'hello-kitty.component.html'],
  ]) {
    it(input, () => expect(rule.replace({ orgString: input })).toBe(output));
  }

  const id = 'com.domain.example.isomorphiclibv21';
  const dest = 'dev.taon.agency';
  for (const input of [
    "'" + id + ' => ' + dest + "'",
    '"' + id + ' -> ' + dest + '"',
    id + '=>' + dest,
  ]) {
    it(input, () => {
      const [r] = RenameRule.from(input);
      expect(r.toString()).toBe(id + ' => ' + dest);
      expect(r.replaceInString('appId: "' + id + '"; ' + id + '.debug')).toBe(
        'appId: "' + dest + '"; ' + dest + '.debug',
      );
      expect(r.includes(dest)).toBe(true);
      expect(r.applyTo(id)).toBe(true);
      expect(r.replaceInString(id.replaceAll('.', 'X'))).toBe(
        id.replaceAll('.', 'X'),
      );
    });
  }
  it('parses multiple quoted rules', () => {
    expect(
      RenameRule.from(
        "'" + id + ' => ' + dest + '\'  \n "my entity -> hello kitty"',
      ).map(String),
    ).toEqual([id + ' => ' + dest, 'my entity => hello kitty']);
  });
  for (const invalid of [
    'a => ',
    ' -> b',
    'a => b -> c',
    "'a -> b",
    'missing',
  ]) {
    it('rejects ' + invalid, () =>
      expect(() => RenameRule.from(invalid)).toThrow(),
    );
  }
  it('keeps literal replacement tokens', () =>
    expect(new RenameRule('a+b', '$&$1').replaceInString('a+b')).toBe('$&$1'));
  it('uses the first matching style by default', () =>
    expect(rule.replace({ orgString: 'myEntity my-entity my-entity' })).toBe(
      'myEntity hello-kitty hello-kitty',
    ));
  it('renames a complete component', () => {
    expect(
      new RenameRule('myEntity', 'HelloKitty').replaceInString(
        '<app-my-entity [myEntity]="myEntity.id"></app-my-entity>\r\nclass MyEntityComponent {}',
      ),
    ).toBe(
      '<app-hello-kitty [helloKitty]="helloKitty.id"></app-hello-kitty>\r\nclass HelloKittyComponent {}',
    );
  });
  it('never rescans output', () =>
    expect(
      new RenameRule('my-entity', 'my-entity-details').replaceInString(
        'my-entity MyEntity',
      ),
    ).toBe('my-entity-details MyEntityDetails'));
  it('keeps version numbers attached', () =>
    expect(
      new RenameRule('appV21', 'siteV22').replaceInString(
        'app-v21 app-v-21 AppV21',
      ),
    ).toBe('site-v22 site-v-22 SiteV22'));
  const weak = new RenameRule('entity', 'hello-kitty');
  it('distinguishes selectors and expressions on one line', () =>
    expect(
      weak.replaceInString(
        '<app-entity [entity]="entity">{{ entity.name }}</app-entity>',
      ),
    ).toBe(
      '<app-hello-kitty [helloKitty]="helloKitty">{{ helloKitty.name }}</app-hello-kitty>',
    ));
  it('handles dependency injection', () =>
    expect(weak.replaceInString('entity = inject(EntityService);')).toBe(
      'helloKitty = inject(HelloKittyService);',
    ));
  it('uses file context', () =>
    expect(
      weak.replace({ fileName: 'app.ts', orgString: 'return entity;' }),
    ).toBe('return helloKitty;'));
  it('accepts explicit context', () =>
    expect(weak.replace({ context: 'class', orgString: 'entity' })).toBe(
      'helloKitty',
    ));
  it('recognizes both possible results', () =>
    expect(['helloKitty', 'hello-kitty'].every(v => weak.includes(v))).toBe(
      true,
    ));
  it('matches actual variants', () =>
    expect(rule.applyTo('MyEntityComponent')).toBe(true));

  it('keeps file names in kebab case', () =>
    expect(weak.replaceInString('./entity.component.ts')).toBe(
      './hello-kitty.component.ts',
    ));
  it('leaves identity and entityless intact', () =>
    expect(weak.replaceInString('identity entityless entityService')).toBe(
      'identity entityless helloKittyService',
    ));
});

describe('RenameRule.from — flexible syntax', () => {
  it.each([
    `asd => asdas`,
    `asd=>asdas`,
    `asd -> asdas`,
    `asd->asdas`,
    `'asd' => 'asdas'`,
    `"asd" => "asdas"`,
    `'asd' => "asdas"`,
    `"asd" => 'asdas'`,
    `'asd'=>asdas`,
    `asd=>'asdas'`,
    `'asd=>asdas'`,
    `"asd=>asdas"`,
    `'asd => asdas'`,
    `"asd -> asdas"`,
    `  'asd'   =>   'asdas'  `,
    `  asd   =>   asdas  `,
  ])('normalizes %s', input => {
    const rules = RenameRule.from(input);

    expect(rules).toHaveLength(1);
    expect(rules[0].from).toBe('asd');
    expect(rules[0].to).toBe('asdas');
    expect(rules[0].toString()).toBe('asd => asdas');
  });

  it.each([
    `'my entity' => 'hello kitty'`,
    `"my entity" -> "hello kitty"`,
    `'my entity => hello kitty'`,
    `my entity => hello kitty`,
  ])('preserves spaces in %s', input => {
    const [rule] = RenameRule.from(input);

    expect(rule.from).toBe('my entity');
    expect(rule.to).toBe('hello kitty');
  });

  it('accepts multiple rules with mixed syntax', () => {
    const rules = RenameRule.from(`
      'asd => asdas'
      "hello" => "world"
      'my entity' -> 'hello kitty'
      "foo=>bar"
    `);

    expect(rules.map(String)).toEqual([
      'asd => asdas',
      'hello => world',
      'my entity => hello kitty',
      'foo => bar',
    ]);
  });

  it('preserves application IDs', () => {
    const [rule] = RenameRule.from(
      `'com.domain.example.isomorphiclibv21' => 'dev.taon.agency'`,
    );

    expect(rule.from).toBe('com.domain.example.isomorphiclibv21');
    expect(rule.to).toBe('dev.taon.agency');
  });

  it('accepts empty input', () => {
    expect(RenameRule.from('   ')).toEqual([]);
  });
});
