"use strict";
const assert = require("node:assert/strict");
const {classifySource, selectLiveSource, lookupTikTokLive} = require("./browser.js");

const source = "https://example.tiktokcdn.com/live/stream.m3u8?signature=test";
const validRoom = {status_code: 0, data: {status: 2, stream_url: {hls_pull_url: source}}};

async function main() {
  assert.equal(classifySource("https://example.com/a.mp4").type, "file");
  assert.equal(classifySource("https://example.com/a.m3u8?x=1").type, "hls");
  assert.equal(classifySource("https://example.com/a.mpd").type, "dash");
  assert.equal(classifySource("https://www.tiktok.com/@demo/live").name, "demo");
  assert.deepEqual(selectLiveSource(validRoom), {type: "hls", url: source});
  assert.throws(() => selectLiveSource({...validRoom, status_code: 4003110}), /niet vrij/);
  assert.throws(() => selectLiveSource({status_code: 0, data: {status: 4, stream_url: {hls_pull_url: source}}}), /nu LIVE/);
  assert.throws(() => selectLiveSource({status_code: 0, data: {status: 2, stream_url: {hls_pull_url: "https://example.com/live.m3u8"}}}), /geen HTTPS/);
  const result = await lookupTikTokLive("demo", undefined, async (url, options) => {
    assert.equal(new URL(url).hostname, "webcast.tiktok.com");
    assert.equal(new URL(url).searchParams.get("unique_id"), "demo");
    assert.equal(options.credentials, "include");
    assert.equal(options.mode, "cors");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers, undefined);
    return {ok: true, json: async () => validRoom};
  });
  assert.deepEqual(result, {type: "hls", url: source});
  await assert.rejects(lookupTikTokLive("demo", undefined, async () => { throw new TypeError("Failed to fetch"); }), /kon TikToks LIVE-informatie niet lezen/);
  await assert.rejects(lookupTikTokLive("demo", undefined, async () => ({ok: false})), /geweigerd/);
  console.log("Browser-resolver tests geslaagd (gesimuleerde TikTok-responsen).");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
