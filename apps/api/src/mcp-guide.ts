import { z } from "zod";

export const guideInput=z.object({
 topic:z.enum(["overview","lists","wishes","archive","sharing","people","groups","profile","notes","inbox","settings","push","attachments","login","install"]).default("overview"),
 language:z.enum(["pl","en"]).default("en"),
 username:z.string().regex(/^@?[a-zA-Z0-9_-]{3,24}$/).optional().describe("For people only. Prefills a friend request without sending it.")
}).strict();

type Guide=z.infer<typeof guideInput>;
type Entry={path:string;pl:[string,string,string];en:[string,string,string]};
const pages:Record<Guide["topic"],Entry>={
 overview:{
  path:"/",
  pl:["Otwórz Listy, Zachcianki lub Notatki.","W Ustawieniach znajdziesz profil, wygląd i powiadomienia.","Link otwiera ekran. Dostęp zależy od zalogowanego konta."],
  en:["Open Lists, Wishes or Notes.","Open Settings for your profile, appearance and notifications.","Links open screens. Access depends on the signed-in account."]
 },
 lists:{
  path:"/?view=lists",
  pl:["Listy → Nowa lista. Wybierz rodzaj i nazwę.","Utwórz listę, otwórz ją i dodaj pierwszą rzecz.","Na aktywnej liście rzeczy dodają właściciel i edytorzy."],
  en:["Lists → New list. Choose a type and name.","Create the list, open it and add your first item.","Only owners and editors can add items to active lists."]
 },
 wishes:{
  path:"/?view=wishes",
  pl:["Zachcianki → Nowa zachcianka. Podaj nazwę.","Wybierz priorytet, dodaj opis lub zdjęcie i zapisz.","Możesz przypiąć do trzech niespełnionych zachcianek na liście."],
  en:["Wishes → New wish. Enter a name.","Choose a priority, add a description or photo and save.","You can pin up to three pending wishes per list."]
 },
 archive:{
  path:"/?view=archive",
  pl:["Otwórz Archiwum i wybierz listę.","Wybierz Przywróć, żeby znów ją edytować.","Tylko właściciel może przywrócić lub trwale usunąć zarchiwizowaną listę."],
  en:["Open Archive and select a list.","Choose Restore to edit it again.","Only the owner can restore or permanently delete an archived list."]
 },
 sharing:{
  path:"/?view=lists",
  pl:["Listy → otwórz swoją listę → Osoby.","Wpisz @login albo wybierz osobę lub grupę i zaproś.","Dostęp wymaga przyjęcia zaproszenia. Domyślnie na liście zachcianek można oznaczać spełnienie, na zakupach i checklistach można edytować."],
  en:["Lists → open a list you own → People.","Enter @username or choose a person or group and invite them.","Access starts on acceptance. The default role is completion-only for wishes and editor for shopping and checklists."]
 },
 people:{
  path:"/?view=people",
  pl:["Listy lub Ustawienia → ikona dwóch osób → Osoby i grupy.","Wpisz @login i wyślij zaproszenie do znajomych. Otrzymane zaproszenia możesz przyjąć lub odrzucić.","Znajomość wymaga akceptacji i sama nie udostępnia list."],
  en:["Lists or Settings → two-person icon → People and groups.","Enter @username and send a friend request. Accept or decline incoming requests here.","Friendship requires acceptance and grants no list access by itself."]
 },
 groups:{
  path:"/?view=people",
  pl:["Listy lub Ustawienia → ikona dwóch osób → Grupy.","Utwórz grupę, nazwij ją, dodaj osoby i zapisz. Wybierz grupę przy zapraszaniu na listę.","Grupa jest prywatnym szablonem zaproszeń. Zmiana składu nie zmienia dostępu do list."],
  en:["Lists or Settings → two-person icon → Groups.","Create a group, name it, add people and save. Choose it when inviting people to a list.","Groups are private invitation templates. Editing one leaves existing list access unchanged."]
 },
 profile:{
  path:"/?view=profile",
  pl:["Ustawienia → Profil. Otwórz edycję i zmień nazwę, awatar lub opis.","Zmianę loginu potwierdź obecnym hasłem w aplikacji. Zapisz zmiany.","Możesz zobaczyć profile znajomych i osób ze wspólnych aktywnych list."],
  en:["Settings → Profile. Edit your display name, avatar or bio.","For a username change, confirm your current password in the app. Save changes.","You can view friends and people who share an active list with you."]
 },
 notes:{
  path:"/?view=notes",
  pl:["Notatki → Nowa karteczka. Wybierz osobę lub listę.","Dodaj tytuł, treść, kolor lub zdjęcia i zapisz.","Notatkę na liście widzą jej członkowie. Notatka dla dwóch osób wymaga znajomości lub wspólnej aktywnej listy. Edycja tekstu usuwa układ OpenUI."],
  en:["Notes → New sticky note. Choose a person or list.","Add a title, text, color or photos and save.","List notes are visible to members. A two-person note requires friendship or a shared active list. Editing the text removes the OpenUI layout."]
 },
 inbox:{
  path:"/?view=inbox",
  pl:["Powiadomienia → Nowa wiadomość. Wybierz znajomego lub osobę ze wspólnej aktywnej listy.","Wpisz temat i wiadomość, opcjonalnie dodaj ikonę, link lub zdjęcie i wyślij.","Tylko odbiorca otworzy wiadomość. Limit to 2000 znaków i jedno zdjęcie."],
  en:["Notifications → New message. Choose a friend or someone on a shared active list.","Enter a subject and message, optionally add an icon, link or photo and send.","Only the recipient can open the message. Limit of 2,000 characters and one photo."]
 },
 settings:{
  path:"/?view=settings",
  pl:["Ustawienia → Motyw lub Język.","Wybierz jasny lub ciemny motyw, polski lub angielski język albo ustawienia systemowe. Możesz też zmienić kolor akcentu.","Dostępne języki to polski i angielski."],
  en:["Settings → Theme or Language.","Choose light or dark, Polish or English, or follow the system. You can also change the accent color.","The available languages are Polish and English."]
 },
 push:{
  path:"/?view=settings",
  pl:["Ustawienia → Powiadomienia → Powiadomienia systemowe. Zezwól na powiadomienia.","Wybierz Wyślij testowe powiadomienie. Jeśli są zablokowane, sprawdź uprawnienia w systemie i przeglądarce.","Na iPhonie otwórz aplikację z ekranu początkowego. Wysłanie testu nie potwierdza dostarczenia."],
  en:["Settings → Notifications → System notifications. Grant permission.","Choose Send test notification. If blocked, check browser and system permissions.","On iPhone open the app from the Home Screen. Sending a test does not confirm delivery."]
 },
 attachments:{
  path:"/?view=lists",
  pl:["Otwórz edycję rzeczy lub notatki → Dodaj zdjęcie.","Zrób zdjęcie aparatem telefonu, wybierz je z galerii lub wklej i zapisz. Aplikacja przygotuje obraz do wysłania.","Do trzech zdjęć na rzecz lub notatkę, jedno na wiadomość. Zapisany plik JPEG lub WebP może mieć do 300 KiB i 2048 px na bok."],
  en:["Edit an item or note → Add photo.","Take a photo on your phone, choose one from the gallery or paste it, then save. The app prepares the upload.","Up to three photos per item or note and one per message. Stored JPEG or WebP files are limited to 300 KiB and 2048 px per side."]
 },
 login:{
  path:"/login",
  pl:["Otwórz ekran logowania. Wpisz login i hasło.","Zaloguj się lub utwórz konto, jeśli go nie masz.","Hasło wpisuj tylko w aplikacji. Logowanie wymaga internetu."],
  en:["Open the login screen. Enter your username and password.","Sign in or create an account if needed.","Enter passwords only in the app. Sign-in requires an internet connection."]
 },
 install:{
  path:"/",
  pl:["Na iPhonie otwórz Zachciankę w Safari → Udostępnij → Do ekranu początkowego.","W innych przeglądarkach wybierz instalację aplikacji w menu, jeśli jest dostępna. Uruchom ją z ikony.","Instalacja zależy od przeglądarki. Aplikacja wymaga internetu."],
  en:["On iPhone open Zachcianka in Safari → Share → Add to Home Screen.","In other browsers use the install option in the browser menu if available. Launch from the icon.","Installation depends on browser support. The app requires a connection."]
 }
};

export function appGuide(origin:string,{topic,language,username}:Guide,contactId?:string){
 const page=pages[topic],url=new URL(page.path,origin);
 if(username){
  if(topic!=="people")throw Error("Use username only with topic people.");
  url.search=new URLSearchParams({friend:username.replace(/^@/,"")}).toString();
 }
 if(contactId){
  url.search=new URLSearchParams({profile:contactId}).toString();
  const steps=language==="pl"
   ?["Listy lub Ustawienia → ikona dwóch osób.","Wybierz osobę, aby otworzyć jej profil."]:
   ["Lists or Settings → two-person icon.","Choose the person to open their profile."];
  return {topic,language,app_url:url.href,steps,limit:page[language][2]};
 }
 const [first,second,limit]=page[language];
 return {topic,language,app_url:url.href,steps:[first,second],limit,topics:topic==="overview"?Object.keys(pages):undefined};
}
