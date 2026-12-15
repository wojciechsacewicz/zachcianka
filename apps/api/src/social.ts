import { AppError, consumeLimits, minutes } from "./security.js";
import { now, uuid, type Store, type User } from "./storage.js";

type Person=Pick<User,"id"|"username"|"display_name">&{avatar?:string|null};
type Group={id:string;name:string;emoji:string;members:Person[]};
const missing=()=>new AppError(404,"Request or group not found.","not_found");
const unknownUser=()=>new AppError(404,"No account with that username.","user_not_found");

export async function people(db:Store,user:User){
 const [contacts,relationships,rows]=await Promise.all([
  db.all<Person>(`SELECT u.id,u.username,u.display_name,u.avatar FROM social_contacts c
   JOIN users u ON u.id=c.peer_id WHERE c.user_id=? ORDER BY u.username`,user.id),
  db.all<Person&{kind:"incoming"|"outgoing"|"friends"}>(`SELECT u.id,u.username,u.display_name,
   CASE WHEN f.accepted_at IS NOT NULL THEN 'friends' WHEN f.recipient_id=? THEN 'incoming' ELSE 'outgoing' END AS kind
   FROM friendships f JOIN users u ON u.id=CASE WHEN f.recipient_id=? THEN f.requester_id ELSE f.recipient_id END
   WHERE f.requester_id=? OR f.recipient_id=? ORDER BY u.username`,user.id,user.id,user.id,user.id),
  db.all<{group_id:string;name:string;emoji:string;id:string|null;username:string;display_name:string}>(
   `SELECT g.id AS group_id,g.name,g.emoji,u.id,u.username,u.display_name FROM invitation_groups g
    LEFT JOIN invitation_group_members m ON m.group_id=g.id LEFT JOIN users u ON u.id=m.user_id
    WHERE g.owner_id=? ORDER BY g.name,g.id,u.username`,user.id)
 ]);
 const buckets:Record<"incoming"|"outgoing"|"friends",Person[]>={incoming:[],outgoing:[],friends:[]};
 const accepted=new Map(contacts.map(person=>[person.id,person]));
 for(const {kind,...person} of relationships)buckets[kind].push(accepted.get(person.id)??person);
 const groups=new Map<string,Group>();
 for(const {group_id,name,emoji,id,username,display_name} of rows){
  const group:Group=groups.get(group_id)??{id:group_id,name,emoji,members:[]};
  if(id)group.members.push({id,username,display_name});
  groups.set(group_id,group);
 }
 return {people:contacts,...buckets,groups:[...groups.values()]};
}

export async function requestFriend(db:Store,user:User,username:string){
 const target=await db.byUsername(username);
 if(!target)throw unknownUser();
 if(target.id===user.id)throw new AppError(400,"You cannot add yourself.","self_invite");
 await consumeLimits(db,[
  {key:"friend:"+user.id,max:20,windowMs:minutes(60)},
  {key:`friend-pair:${user.id}:${target.id}`,max:3,windowMs:minutes(24*60)}
 ],"Too many friend requests. Try again later.");
 const result=await db.run("INSERT INTO friendships(requester_id,recipient_id) VALUES(?,?) ON CONFLICT DO NOTHING",user.id,target.id);
 if(!result.meta.changes)throw new AppError(409,"Already friends or a request is pending.","friendship_exists");
 return target.id;
}

export async function acceptFriend(db:Store,user:User,peer:string){
 const result=await db.run("UPDATE friendships SET accepted_at=? WHERE requester_id=? AND recipient_id=? AND accepted_at IS NULL",now(),peer,user.id);
 if(!result.meta.changes)throw missing();
 return {ok:true};
}

export async function removeFriend(db:Store,user:User,peer:string){
 const result=await db.run(`DELETE FROM friendships WHERE (requester_id=? AND recipient_id=?)
  OR (recipient_id=? AND requester_id=?)`,user.id,peer,user.id,peer);
 if(!result.meta.changes)throw missing();
 return {ok:true};
}

export async function saveGroup(db:Store,user:User,input:{name:string;emoji:string;usernames:string[]},groupId?:string){
 const {name,emoji,usernames}=input,id=groupId??uuid();
 const members=await db.all<Person>(`SELECT id,username,display_name FROM users
  WHERE username IN (SELECT value FROM json_each(?)) ORDER BY username`,JSON.stringify(usernames));
 if(members.length!==usernames.length)throw unknownUser();
 if(members.some(member=>member.id===user.id))throw new AppError(400,"You cannot add yourself.","self_invite");
 const [saved]=await db.batch([
  groupId?{sql:"UPDATE invitation_groups SET name=?,emoji=? WHERE id=? AND owner_id=?",values:[name,emoji,id,user.id]}
   :{sql:"INSERT INTO invitation_groups(id,owner_id,name,emoji) VALUES(?,?,?,?)",values:[id,user.id,name,emoji]},
  {sql:"DELETE FROM invitation_group_members WHERE group_id IN (SELECT id FROM invitation_groups WHERE id=? AND owner_id=?)",values:[id,user.id]},
  {sql:`INSERT INTO invitation_group_members(group_id,user_id)
    SELECT g.id,m.value FROM invitation_groups g,json_each(?) m WHERE g.id=? AND g.owner_id=?`,
   values:[JSON.stringify(members.map(member=>member.id)),id,user.id]}
 ]);
 if(!saved?.meta.changes)throw missing();
 return {group:{id,name,emoji,members}};
}

export async function deleteGroup(db:Store,user:User,id:string){
 const result=await db.run("DELETE FROM invitation_groups WHERE id=? AND owner_id=?",id,user.id);
 if(!result.meta.changes)throw missing();
 return {ok:true};
}

export async function groupRecipients(db:Store,user:User,id:string){
 const members=await db.all<{user_id:string}>(`SELECT m.user_id FROM invitation_groups g
  JOIN invitation_group_members m ON m.group_id=g.id WHERE g.id=? AND g.owner_id=?`,id,user.id);
 if(!members.length)throw missing();
 return members.map(member=>member.user_id);
}
