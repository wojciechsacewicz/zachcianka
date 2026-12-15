# Zachcianka MCP

Connect a Streamable HTTP client to `https://your-domain.example/mcp`. Use the protected-resource metadata advertised by the HTTP 401 challenge, OAuth authorization code with PKCE S256, and the exact MCP URL as the resource. Send the bearer token on each request. Request `lists:read` for discovery and downloads, `lists:write` for edits and uploads. Each scope is independent. A scope never grants membership.

## App links and help

JSON detail reads and successful writes return a top-level `app_url` when the caller can open the result. After saving, use the exact returned URL in `[Tutaj jest moja zmiana](exact url)`. Never construct links from IDs or use a message’s `redirect_url` as the app link. The app still checks access for the signed-in user.

- Single additions and edits link to the item or note. Item links follow moves. Screenshot uploads link to the parent. Image downloads remain a single image block.
- Batches link once to the common list or the Lists screen for mixed lists. Deleted content and lost access link to a surviving screen. Compact results omit links.
- Only recipients get a message link, from `get_notification` or `mark_notification_read`. A successful `send_notification` confirms storage without giving the sender a recipient-only URL.

Call `get_app_guide` with any valid MCP grant for human instructions. Omit arguments for an English overview and topic index. Pass `{"topic":"groups","language":"pl"}` for Polish steps and limits. Topics include `overview`, `lists`, `wishes`, `archive`, `sharing`, `people`, `groups`, `profile`, `notes`, `inbox`, `settings`, `push`, `attachments`, `login` and `install`. With `people`, an optional `username` such as `@alex` prefills a friend request. The guide never sends it or changes access. With `profile`, pass an optional `profile_id` from `list_notification_recipients` to open a contact’s profile. This lookup requires `notifications:send` and rechecks the contact relationship.

## Find and edit content

| Task | Tools and fields |
| --- | --- |
| Find lists | `list_lists` returns IDs, kinds, roles and counts. Use `get_list` for full detail. |
| Find items | `search_items` defaults to pending items. Use `status: "all"` to include completed items. Pass an ID to `get_item`. |
| Find notes and people | `list_notes` with `compact: true` returns summaries and people. Use `get_note` for one body and revision. Omitting compact preserves the legacy full feed. |
| Add items | `add_items` accepts 1–30 items, a list ID, exact name or unique kind, and an optional `operation_id`. Reuse it for retries. The response includes saved item IDs. |
| Add notes | Use `add_sticky_note` with a list ID or `create_shared_note` with a partner ID from the people array. `create_shared_rich_note` remains available. |
| Edit | Use `update_item` or `edit_sticky_note`. Include the current `changes.expectedRevision` for notes. On conflict, reread before editing. |

Pass `nextCursor` as `cursor` with the same filters for the next page of compact results. Page size defaults to 20 and tops out at 50. For shopping and checklist additions selected by name or kind, matching pending titles are skipped by default. Explicit IDs retain duplicates unless you set `skip_existing: true`. Notifications default to one aggregate push for a new batch.

## Markdown and OpenUI

Use `note` for item Markdown (10,000 characters) and `body` for note Markdown (20,000). Priority is 1–3, default 2. Wishes, shopping items, checklist items and both note types support the same declarative `rich` blocks. The server generates Markdown from rich blocks. Omit both fields to preserve the layout when renaming. Use `rich: null` to remove it explicitly.

Example arguments for `add_items` on a unique shopping list

```json
{
  "list_kind": "shopping",
  "operation_id": "shopping-trip-001",
  "items": [
    {"title": "Milk", "emoji": "🥛", "note": "**Two** cartons"},
    {"title": "Tea", "emoji": "🍵", "rich": [{"type": "tip", "text": "Choose loose leaf"}]}
  ]
}
```

See `tools/list` for block fields. A layout accepts 1–24 blocks, up to six public images and 19,000 serialized characters, subject to the Markdown limits. Use verified public HTTPS links only for public image blocks. Keep private screenshots out of Markdown and public links.

## Private screenshots

1. Obtain the item or note ID from the creation result or discovery.
2. Call `add_screenshot` with the following fields. Replace placeholders before calling.
3. Save the returned metadata. To rediscover it, read `attachments` on `get_item` or `get_note`.
4. Call `get_screenshot` with `target` and `attachment_id` only when the image is needed. It returns one MCP image block with `mimeType` and base64 `data`. Listings and detail responses contain no image bytes.

```json
{
  "target": "note",
  "target_id": "<note UUID>",
  "attachment_id": "<fresh UUID>",
  "mime_type": "image/webp",
  "data": "<standard padded base64>"
}
```

Use `target: "item"` for items. Reuse the same attachment UUID, parent and payload on retry. Omitting the UUID generates a new one each time. Reusing an existing ID on the same parent returns the original metadata and leaves the image unchanged.

- JPEG or WebP only (`image/jpeg`, `image/webp`), at most 300 KiB decoded, 409,600 base64 characters, 2048 pixels per side. No URL, data URI, whitespace or network fetch.
- Up to three attachments per item or note, subject to shared storage quotas of 15 MiB per owner and 300 MiB overall.
- Current list members can read. Owners and editors can add on active lists. Both participants of a paired note can read and add while they are friends or share an active list.
- Missing scope requires reconnection with the requested scope. An inaccessible or missing image returns a tool error. Check access and the target kind before retrying.

## Private inbox

Use `list_notification_recipients` and `send_notification` with `notifications:send`. The sender and recipient must be accepted friends or share an active list. Send a title, a required Markdown message (up to 2,000 characters) and optionally one screenshot.

```json
{
  "recipient_username": "alex",
  "title": "Weekend",
  "icon": "calendar",
  "message": "**Saturday** at 10",
  "image": { "mime_type": "image/webp", "data": "<standard padded base64>" },
  "idempotency_key": "weekend-plans-01"
}
```

Optional `icon` values are `message`, `heart`, `gift`, `cart`, `bell`, `star`, `calendar`, `check`, `coffee` and `home`. To supply a private icon use `"icon":"custom"` with `icon_image` containing `mime_type` and `data` for a square JPEG or WebP up to 128 pixels and 24 KiB. Device software controls whether an icon appears on a push notification. For a separate message image, use JPEG or WebP up to 300 KiB and 2048 pixels per side. Omit the data URL prefix. Images count toward the sender’s 15 MiB and the shared 300 MiB quota. Reuse the same key and payload on retry. Changing the screenshot requires a new key. The limit is 30 messages per sender per rolling hour.

Only the recipient can use `notifications:read` to retrieve the message. `list_notifications` returns `image_type` or null. `get_notification` returns the message as JSON text followed by an MCP image block when attached. Use `mark_notification_read` to acknowledge it. Pushes contain no image bytes and open the private inbox before following an optional `redirect_url`.
