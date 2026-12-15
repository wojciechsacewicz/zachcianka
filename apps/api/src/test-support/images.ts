export const jpeg=Uint8Array.from(Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDpaKKK+TPfP//Z","base64"));
export const webp=Uint8Array.from(Buffer.from("UklGRjgAAABXRUJQVlA4ICwAAADQAQCdASoBAAEAAUAmJaACdLoB+AADsAD+7z1v/n5nduL+q3/xu3GG+9AAAA==","base64"));
export function nearCapJpeg(){
 const chunks:Uint8Array[]=[jpeg.subarray(0,2)];let remaining=307200-jpeg.length;
 while(remaining>0){const length=Math.min(remaining,65537);const chunk=new Uint8Array(length);chunk[0]=255;chunk[1]=226;new DataView(chunk.buffer).setUint16(2,length-2);chunks.push(chunk);remaining-=length;}
 chunks.push(jpeg.subarray(2));const image=new Uint8Array(307200);let offset=0;for(const chunk of chunks){image.set(chunk,offset);offset+=chunk.length;}return image;
}
export function withMetadata(image:Uint8Array,payload:string){
 const segment=Buffer.from(payload,"latin1"),head=new Uint8Array(4+segment.length);
 head[0]=255;head[1]=225;new DataView(head.buffer).setUint16(2,segment.length+2);head.set(segment,4);
 return Uint8Array.from([...image.subarray(0,2),...head,...image.subarray(2)]);
}
