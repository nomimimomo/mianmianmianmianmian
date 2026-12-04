// Integration state shared by the original manager and its native shortcuts.
let integrated=false,host=null,requestOpen=null;
export const isManagerIntegrated=()=>integrated;
export const getManagerHost=()=>host?.isConnected?host:null;
export function configureManagerIntegration(onOpen){integrated=true;requestOpen=onOpen;}
export function setManagerHost(value){host=value||null;}
export function requestManagerHost(){requestOpen?.();}
export function resetManagerIntegration(){integrated=false;host=null;requestOpen=null;}
