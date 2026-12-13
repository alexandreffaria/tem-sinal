import assert from "node:assert/strict";
import { test } from "node:test";
import { direction, distance, metresText, nearest, nearestLines } from "./public/nearest.js";

// Made-up cells: the "h3" here is the centre itself, so the tests need no H3 index.
const centre = (h3) => h3.split(",").map(Number);
const cell = (lat, lng, carriers) => ({ h3: `${lat},${lng}`, carriers });
const SIGNAL = { serviceN: 10, emergencyN: 0, noServiceN: 0 };
const EMERGENCY = { serviceN: 0, emergencyN: 10, noServiceN: 0 };
const NONE = { serviceN: 0, emergencyN: 0, noServiceN: 10 };

const here = { lat: -20, lng: -45 };

test("a degree of latitude is about 111 km", () => {
  assert.ok(Math.abs(distance({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }) - 111195) < 1);
});

test("directions are one of 8", () => {
  assert.deepEqual(direction(here, { lat: -19.9, lng: -45 }), { pt: "norte", en: "north" });
  assert.deepEqual(direction(here, { lat: -19.9, lng: -44.9 }), { pt: "nordeste", en: "northeast" });
  assert.deepEqual(direction(here, { lat: -20, lng: -44.9 }), { pt: "leste", en: "east" });
  assert.deepEqual(direction(here, { lat: -20.1, lng: -45.1 }), { pt: "sudoeste", en: "southwest" });
  assert.deepEqual(direction(here, { lat: -20, lng: -45.1 }), { pt: "oeste", en: "west" });
});

test("distances read as metres or kilometres", () => {
  assert.equal(metresText(3, ","), "10 m");
  assert.equal(metresText(347, ","), "350 m");
  assert.equal(metresText(994, ","), "990 m");
  assert.equal(metresText(999, ","), "1,0 km");
  assert.equal(metresText(1234, ","), "1,2 km");
  assert.equal(metresText(1234, "."), "1.2 km");
});

test("finds the nearest signal and the nearest emergency, for the chosen carrier only", () => {
  const cells = [
    cell(-20.02, -45, { A: SIGNAL }),
    cell(-20.01, -45, { A: EMERGENCY, B: SIGNAL }),
    cell(-20.005, -45, { A: NONE }),
    cell(-20.05, -45, { A: SIGNAL }),
  ];
  const found = nearest(cells, "A", here, centre);
  assert.deepEqual([found.signal.lat, found.emergency.lat], [-20.02, -20.01]);
  assert.deepEqual(nearestLines(found, here), [
    { pt: "Sinal a 2,2 km para sul", en: "Signal 2.2 km to the south" },
    { pt: "Só emergência a 1,1 km para sul", en: "Emergency calls only 1.1 km to the south" },
  ]);
});

test("emergency calls aren't mentioned when signal is as near", () => {
  const found = nearest([cell(-20, -45.001, { A: SIGNAL })], "A", here, centre);
  assert.deepEqual(nearestLines(found, here), [{ pt: "Sinal a 100 m para oeste", en: "Signal 100 m to the west" }]);
});

test("a cell where you are is here", () => {
  const found = nearest([cell(-20.0001, -45, { A: SIGNAL })], "A", here, centre);
  assert.deepEqual(nearestLines(found, here), [{ pt: "Sinal aqui", en: "Signal here" }]);
});

test("only emergency calls, or nothing, near", () => {
  const onlyEmergency = nearest([cell(-20.01, -45, { A: EMERGENCY })], "A", here, centre);
  assert.deepEqual(nearestLines(onlyEmergency, here), [
    { pt: "Nenhum sinal medido perto daqui", en: "No signal measured near here" },
    { pt: "Só emergência a 1,1 km para sul", en: "Emergency calls only 1.1 km to the south" },
  ]);
  const nothing = nearest([cell(-20.01, -45, { A: NONE, B: SIGNAL })], "A", here, centre);
  assert.deepEqual(nearestLines(nothing, here), [{ pt: "Nenhum sinal medido perto daqui", en: "No signal measured near here" }]);
});
