import test from "node:test";
import assert from "node:assert/strict";
import { displayDay, isoDay, monthDays, parseDay, shiftDay, shiftMonth, todayDay } from "./calendar";

test("calendar days reject invalid dates and keep leap years",()=>{
 assert.deepEqual(parseDay("2028-02-29"),{year:2028,month:2,day:29});
 assert.equal(parseDay("2027-02-29"),null);
 assert.equal(parseDay("2026-13-01"),null);
 assert.equal(parseDay("2026-12-00"),null);
 assert.equal(parseDay("2026-2-4"),null);
 assert.equal(parseDay(""),null);
});
test("calendar month grid is Monday first, fixed six weeks and date-only",()=>{
 const october=monthDays(2026,10);
 assert.equal(october.length,42);
 assert.deepEqual(october.slice(0,4),[null,null,null,"2026-10-01"]);
 assert.equal(october[34],null);
 assert.equal(october.filter(Boolean).length,31);
 const february=monthDays(2028,2);
 assert.equal(february.filter(Boolean).length,29);
});
test("day and month arithmetic crosses DST, year and leap boundaries",()=>{
 assert.equal(shiftDay("2026-03-28",2),"2026-03-30");
 assert.equal(shiftDay("2026-10-24",2),"2026-10-26");
 assert.equal(shiftDay("2028-02-28",1),"2028-02-29");
 assert.equal(shiftDay("2028-02-29",1),"2028-03-01");
 assert.equal(shiftDay("2026-12-31",1),"2027-01-01");
 assert.deepEqual(shiftMonth(2026,1,-1),{year:2025,month:12});
 assert.deepEqual(shiftMonth(2026,12,2),{year:2027,month:2});
});
test("display uses calendar day, not host timezone's preceding date",()=>{
 assert.equal(isoDay(2026,1,2),"2026-01-02");
 assert.equal(displayDay("2026-01-02","en",{day:"numeric",month:"long",year:"numeric"}),"2 January 2026");
 assert.equal(todayDay(new Date("2026-10-15T12:00:00Z")).length,10);
});
