'use client';
/** Only public observations are cached. Browser storage is optional. */
export function readBrowserObservation<T>(key:string,valid:(value:unknown)=>value is T,maxBytes=1_000_000):T|null{
 try{const value=localStorage.getItem(`funboy-observations-v3:${key}`);if(!value||value.length>maxBytes)return null;const parsed:unknown=JSON.parse(value);return valid(parsed)?parsed:null;}catch{return null;}
}
export function saveBrowserObservation(key:string,value:unknown,maxBytes=1_000_000):void{
 try{const encoded=JSON.stringify(value);if(encoded.length<=maxBytes)localStorage.setItem(`funboy-observations-v3:${key}`,encoded);}catch{/* A quota or privacy setting must not remove the visible data. */}
}
