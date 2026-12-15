/** Calendar days are strings, never timestamps. All arithmetic is UTC to avoid DST shifts. */
export type CalendarDay = { year:number; month:number; day:number };

export function isoDay(year:number, month:number, day:number):string {
 return [String(year).padStart(4,"0"),String(month).padStart(2,"0"),String(day).padStart(2,"0")].join("-");
}
export function parseDay(value:string|null|undefined):CalendarDay|null {
 if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const year=Number(value.slice(0,4)),month=Number(value.slice(5,7)),day=Number(value.slice(8,10));
 if(year<1||year>9999||month<1||month>12||day<1||day>31)return null;
 const last=new Date(Date.UTC(year,month,0)).getUTCDate();
 return day<=last?{year,month,day}:null;
}
export function todayDay(now=new Date()):string {
 return isoDay(now.getFullYear(),now.getMonth()+1,now.getDate());
}
export function shiftDay(value:string,offset:number):string {
 const d=parseDay(value);
 if(!d)return value;
 const next=new Date(Date.UTC(d.year,d.month-1,d.day+offset));
 return isoDay(next.getUTCFullYear(),next.getUTCMonth()+1,next.getUTCDate());
}
export function shiftMonth(year:number,month:number,offset:number):{year:number;month:number} {
 const date=new Date(Date.UTC(year,month-1+offset,1));
 return {year:date.getUTCFullYear(),month:date.getUTCMonth()+1};
}
export function monthDays(year:number,month:number):Array<string|null> {
 const first=(new Date(Date.UTC(year,month-1,1)).getUTCDay()+6)%7;
 const count=new Date(Date.UTC(year,month,0)).getUTCDate();
 return Array.from({length:42},(_,index)=> {
  const day=index-first+1;
  return day>=1&&day<=count?isoDay(year,month,day):null;
 });
}
export function displayDay(value:string,language:"pl"|"en",options:Intl.DateTimeFormatOptions={day:"numeric",month:"long",year:"numeric"}):string {
 const d=parseDay(value);
 if(!d)return value;
 return new Intl.DateTimeFormat(language==="pl"?"pl-PL":"en-GB",{...options,timeZone:"UTC"}).format(new Date(Date.UTC(d.year,d.month-1,d.day,12)));
}
