import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('Apify Actor configuration files', () => {
  it('has valid .actor/actor.json v1 specification', () => {
    const actor = JSON.parse(fs.readFileSync(path.join(ROOT, '.actor/actor.json'), 'utf8'));
    assert.equal(actor.actorSpecification, 1);
    assert.equal(actor.name, 'autotouch-leads-sync');
    assert.match(actor.version, /^\d+\.\d+$/);
    assert.equal(actor.dockerfile, '../Dockerfile');
    assert.equal(actor.input, './input_schema.json');
    assert.equal(actor.output, './output_schema.json');
    assert.equal(actor.readme, '../README.md');
  });

  it('has valid .actor/input_schema.json v1 specification', () => {
    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, '.actor/input_schema.json'), 'utf8'));
    assert.equal(schema.schemaVersion, 1);
    assert.equal(schema.type, 'object');
    assert.ok(schema.title);
    assert.equal(schema.properties.apiKey.isSecret, true);
    assert.deepEqual(schema.properties.recordType.enum, ['leads', 'companies']);
    assert.deepEqual(schema.properties.mode.enum, ['upsert', 'create_only']);
    assert.equal(schema.properties.dryRun.default, false);
    for (const [key, prop] of Object.entries(schema.properties)) {
      assert.ok(prop.title, `missing title on ${key}`);
      assert.ok(prop.type, `missing type on ${key}`);
      assert.ok(prop.description, `missing description on ${key}`);
      if (prop.type === 'string') {
        assert.ok(prop.editor, `missing editor on string field ${key}`);
      }
    }
  });

  it('has valid .actor/output_schema.json v1 specification', () => {
    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, '.actor/output_schema.json'), 'utf8'));
    assert.equal(schema.actorOutputSchemaVersion, 1);
    assert.ok(schema.title);
    assert.equal(schema.properties.results.type, 'string');
    assert.equal(schema.properties.results.template, '{{links.apiDefaultDatasetUrl}}/items');
    assert.equal(schema.properties.summary.type, 'string');
    assert.equal(schema.properties.summary.template, '{{links.apiDefaultKeyValueStoreUrl}}/records/SUMMARY');
  });

  it('README includes required links and avoids banned copy', () => {
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    assert.ok(readme.includes('https://www.autotouch.ai'));
    assert.ok(readme.includes('https://www.autotouch.ai/docs/api/quickstart'));
    assert.ok(readme.includes('https://www.autotouch.ai/integrations'));
    assert.ok(readme.includes('https://app.autotouch.ai'));

    const banned = [
      /\brevolutionize\b/i,
      /\bgame-changing\b/i,
      /\bcutting-edge\b/i,
      /\bseamless\w*\b/i,
      /\bunlock\b/i,
      /\bships\b/i,
      /\bsms\b/i,
      /\bfree plan\b/i,
    ];
    for (const pattern of banned) {
      assert.equal(pattern.test(readme), false, `README matched banned pattern ${pattern}`);
    }
  });
});
