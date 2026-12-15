import assert from "node:assert/strict";
import { test } from "node:test";
import { orderWishes, type WishSortMode } from "./order.js";

function item(id:string, options:Partial<{
 title:string;priority:number;due_date:string|null;completed_at:string|null;pinned_at:string|null;created_at:string;
 }>={}) {
 return {id, title:id,priority:2,due_date:null,completed_at:null,pinned_at:null,created_at:"2026-10-15T10:00:00Z", ...options};
}

test("pins come before every sorting mode, ordered by when they were pinned",()=>{
 const wishes=[
  item("B",{title:"żaba",priority:3,due_date:"2026-10-01",pinned_at:"2026-10-15T12:00:00Z"}),
  item("A",{title:"Ćma",priority:1,due_date:"2026-11-02",pinned_at:"2026-10-15T11:00:00Z"}),
  item("C",{title:"ącki",priority:3,due_date:"2026-09-01"}),
  item("D",{title:"zzz",priority:2})
 ];
 for(const mode of ["newest","oldest","priority","due","alphabetical"] as WishSortMode[]) {
  const sorted=orderWishes(wishes,"pending",mode);
  assert.deepEqual(sorted.slice(0,2).map(w=>w.id),["A","B"]);
 }
 assert.equal(wishes[0]?.id,"B","source is not mutated");
});
test("simultaneously pinned wishes keep the same order for every sorting preference",()=>{
 const wishes=[
  item("b",{title:"Apple",priority:3,pinned_at:"2026-10-15T12:00:00Z"}),
  item("a",{title:"Zebra",priority:1,pinned_at:"2026-10-15T12:00:00Z"})
 ];
 for(const mode of ["newest","oldest","priority","due","alphabetical"] as WishSortMode[]){
  assert.deepEqual(orderWishes(wishes,"pending",mode).map(wish=>wish.id),["a","b"]);
 }
});
test("date sorting puts missing due dates last and uses deterministic ties",()=>{
 const wishes=[item("z",{due_date:null}),item("b",{due_date:"2026-10-18"}),item("a",{due_date:"2026-10-18"}),item("c",{due_date:"2026-10-01"})];
 assert.deepEqual(orderWishes(wishes,"pending","due").map(w=>w.id),["c","a","b","z"]);
});
test("Polish alphabetic collation, priority tie-breaks and oldest/newest",()=>{
 const wishes=[
  item("c",{title:"Żurek",priority:3,created_at:"2026-10-15T12:00:00Z"}),
  item("b",{title:"Łosoś",priority:3,created_at:"2026-10-15T11:00:00Z"}),
  item("a",{title:"Lampa",priority:1,created_at:"2026-10-15T11:00:00Z"}),
  item("d",{title:"Ćma",priority:2,created_at:"2026-10-15T10:00:00Z"})
 ];
 assert.deepEqual(orderWishes(wishes,"pending","alphabetical").map(w=>w.id),["d","a","b","c"]);
 assert.deepEqual(orderWishes(wishes,"pending","priority").map(w=>w.id),["c","b","d","a"]);
 assert.deepEqual(orderWishes(wishes,"pending","oldest").map(w=>w.id),["d","a","b","c"]);
 assert.deepEqual(orderWishes(wishes,"pending","newest").map(w=>w.id),["c","a","b","d"]);
});
test("completed and pending are isolated; fulfilled ignores stale pin metadata",()=>{
 const wishes=[item("p",{pinned_at:"2026-01-01"}),item("c",{pinned_at:"2026-01-01",completed_at:"2026-10-15",created_at:"2026-10-01"}),item("d",{completed_at:"2026-10-15",created_at:"2026-10-02"})];
 assert.deepEqual(orderWishes(wishes,"pending","newest").map(w=>w.id),["p"]);
 assert.deepEqual(orderWishes(wishes,"fulfilled","newest").map(w=>w.id),["d","c"]);
});
