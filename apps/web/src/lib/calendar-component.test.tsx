import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CalendarDatePicker } from "../components/CalendarDatePicker";

test("calendar picker renders an accessible, localized date without native date input",()=>{
 const markup=renderToStaticMarkup(createElement(CalendarDatePicker,{
  value:"2026-10-15",onChange:()=>{},language:"pl",label:"Do kiedy?",optional:"Opcjonalnie"
 }));
 assert.match(markup,/15 października 2026/);
 assert.match(markup,/aria-expanded="false"/);
 assert.match(markup,/aria-haspopup="dialog"/);
 assert.doesNotMatch(markup,/type="date"/);
 assert.match(markup,/Do kiedy\?/);
});
test("calendar picker renders an empty value as an explicit action",()=>{
 const markup=renderToStaticMarkup(createElement(CalendarDatePicker,{
  value:"",onChange:()=>{},language:"en",label:"Until when?",optional:"Optional"
 }));
 assert.match(markup,/Choose date/);
 assert.match(markup,/aria-expanded="false"/);
 assert.doesNotMatch(markup,/type="date"/);
});
