/** 路径前缀映射一致性校验：权威表、推送侧、vendor 副本必须同口径。 */
import assert from 'node:assert/strict';
import { PREFIX_SLUG, slugOf } from './lib/prefix-slug.mjs';
import { PREFIX_SLUG as VENDOR_PREFIX_SLUG } from '../tools/vendor/quark-resource-sync/scripts/lib/site-paths.mjs';

const EXPECTED = {
  mv: 'movie', tv: 'tv', dc: 'documentary', an: 'anime', game: 'game',
  app: 'software', bk: 'ebook', cs: 'course', ot: 'misc',
};

assert.deepStrictEqual(PREFIX_SLUG, EXPECTED, '权威 PREFIX_SLUG 与预期不一致');
assert.deepStrictEqual(VENDOR_PREFIX_SLUG, EXPECTED, 'vendor site-paths.mjs 与权威表不一致');
for (const [prefix, slug] of Object.entries(EXPECTED)) {
  assert.equal(slugOf(`${prefix}-001`), slug, `${prefix}-001 的 slug 不对`);
}
assert.equal(slugOf('xx-001'), '', '未知前缀必须回退空串');
console.log(`路径前缀映射校验通过：${Object.keys(EXPECTED).length} 个前缀（含 vendor 副本）`);
