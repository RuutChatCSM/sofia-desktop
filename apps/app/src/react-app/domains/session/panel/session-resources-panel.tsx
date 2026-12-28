import { useMemo, useState } from "react";
import { deriveRecordedSubagents, deriveCodexSubagents, mergeSessionSubagents } from "./session-subagents";
import { openSubagents } from "./agent-view";
import { openProcessOutput, processName } from "./process-view";
import { SessionSubagentsSection } from "./session-subagents-section";
import { isCollectibleArtifactTarget, isOpenableFileTarget, targetFromFile } from "../artifacts/open-target";
import { FileText, Globe, Images, Link, Terminal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePanelTabStore } from "./panel-tab-store";
import { useSessionResourcesStore } from "./session-resources-store";
import { EMPTY_SESSION_RESOURCES, type SessionSource } from "./session-resources";
import { useCodexSessionStore } from "../codex-session-store";
import { codexItemToToolParts } from "../sync/codex-item-translator";
import { ToolImageViewer } from "@/components/chat/tool-image-viewer";
import { toolImagesFor, type ToolImage } from "@/lib/tool-images";
import { finalAnswerItems, isPresentToolCall, markdownImages } from "./presented-resources";

// Items keep their identity until they change, so caching by item keeps a
// streaming session from re-scanning every tool output for images per frame
// (the tool parts are rebuilt as new objects on every call).
const trackedItemImages=new WeakMap<object,ToolImage[]>();
function imagesForTrackedItem(item:{item:Record<string,unknown>;id:string;status:string},sessionId:string):ToolImage[]{
  const cached=trackedItemImages.get(item);
  if(cached)return cached;
  const images=codexItemToToolParts(item.item,sessionId,item.id,item.status==="done").flatMap(part=>toolImagesFor(part));
  trackedItemImages.set(item,images);
  return images;
}

export function SessionResourcesPanel({sessionId,onOpenFile,onOpenUrl,onReveal,fullSources=false,fullOutputs=false}:{sessionId:string;onOpenFile:(path:string)=>void;onOpenUrl:(url:string)=>void;onReveal?:()=>void;fullSources?:boolean;fullOutputs?:boolean}) {
  const resources=useSessionResourcesStore(state=>state.sessions[sessionId] ?? EMPTY_SESSION_RESOURCES);
  const items=useCodexSessionStore(state=>state.sessions[sessionId]?.items);
  const children=useCodexSessionStore(state=>state.sessions[sessionId]?.subagentSessions);
  // Only what Sofia chose to show: images it presented, and images in its
  // final answers. Images it read or captured to check its own work stay on
  // their steps in the transcript.
  const screenshots=useMemo(()=>{
    const seen=new Set<string>();
    const collected:ToolImage[]=[];
    const add=(image:ToolImage)=>{if(seen.has(image.src))return;seen.add(image.src);collected.push(image);};
    for(const item of items ?? []){
      if(isPresentToolCall(item.item))for(const image of imagesForTrackedItem(item,sessionId))add(image);
    }
    for(const item of finalAnswerItems(items ?? [])){
      const text=typeof item.item.text==="string"?item.item.text:"";
      for(const image of markdownImages(text))add({src:image.src,alt:image.alt,mediaType:image.src.startsWith("data:")?(/^data:([^;,]+)/.exec(image.src)?.[1] ?? "image/png"):"image/png"});
    }
    return collected.reverse();
  },[items,sessionId]);
  // An image Sofia presented shows once, as a thumbnail, not again as a file row.
  const fileOutputs=useMemo(()=>{
    const shown=new Set(screenshots.map(image=>image.alt.toLowerCase()));
    return resources.outputs.filter(artifact=>!shown.has(artifact.name.toLowerCase()));
  },[resources.outputs,screenshots]);
  const [screenshotIndex,setScreenshotIndex]=useState<number|null>(null);
  const [showAllScreenshots,setShowAllScreenshots]=useState(false);
  const subagents=useMemo(()=>mergeSessionSubagents(mergeSessionSubagents(resources.subagents,deriveRecordedSubagents(children ?? [])),deriveCodexSubagents(items ?? [])),[resources.subagents,items,children]);
  const processes=useCodexSessionStore(state=>state.sessions[sessionId]?.backgroundProcesses);
  const inlineImage=(source:SessionSource)=>source.mediaType?.startsWith("image/") && (source.value?.startsWith("data:image/") || source.value?.startsWith("blob:"));
  const request=(action:'create'|'attach')=>window.dispatchEvent(new CustomEvent('sofia:session-resources:action',{detail:{sessionId,action}}));
  const verified=usePanelTabStore(state=>state.transcriptArtifactTargets[sessionId]);
  const fileTarget=(source:SessionSource)=>{
    const targets=verified ?? [];
    const exact=targets.find(target=>isOpenableFileTarget(target) && (target.value===source.value || target.id===targetFromFile(source.value ?? "",95,"source")?.id));
    if(exact)return exact;
    // Artifact resolution can return a workspace-relative path. Reject ambiguous suffixes.
    const matches=targets.filter(target=>isOpenableFileTarget(target) && !target.value.startsWith("/") && source.value?.endsWith(`/${target.value}`));
    return matches.length===1?matches[0]:undefined;
  };
  const sourceAvailable=(source:SessionSource)=>{
    if(inlineImage(source))return true;
    if(!source.value)return false;
    if(source.kind==='url')return true;
    return Boolean(fileTarget(source));
  };
  const openSource=(source:SessionSource)=>{
    if (!source.value)return;
    if(inlineImage(source)){
      const store=usePanelTabStore.getState();
      const id=`source-image:${source.id}`;
      store.openTab(sessionId,{id,type:'source-image',label:source.label,src:source.value});
      store.selectTab(sessionId,id);onReveal?.();return;
    }
    if(source.kind==='url')onOpenUrl(source.value);
    else if(source.kind==='file'&&!/^(data:|blob:)/.test(source.value)) {
      const store=usePanelTabStore.getState();
      const target=fileTarget(source);
      if(!target || !isOpenableFileTarget(target))return;
      store.openTab(sessionId,{id:target.id,type:'artifact',label:source.label,preview:target.preview});store.selectTab(sessionId,target.id);onReveal?.();
    }
  };
  return <section data-computer-preview-obstacle data-session-resources="" className="session-resources-card m-5 flex flex-col rounded-2xl border p-5">
    {!fullSources ? <div><div className="mb-2 flex items-center justify-between"><h2 className="text-muted-foreground">Outputs</h2><Button size="icon-sm" variant="ghost" aria-label="Create an output" onClick={()=>request('create')}><Plus className="size-[18px]" /></Button></div>
      {screenshots.length>0?<div className="mb-2" data-session-screenshots="">
        <div className="grid grid-cols-3 gap-1.5">
          {(showAllScreenshots?screenshots:screenshots.slice(0,6)).map((image,index)=><button key={`${image.src.slice(0,48)}:${index}`} type="button" onClick={()=>setScreenshotIndex(index)} aria-label={`Open ${image.alt}`} title={image.alt} className="aspect-[4/3] overflow-hidden rounded-md border border-border/70 bg-muted/40 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 motion-reduce:transition-none">
            <img src={image.src} alt={image.alt} loading="lazy" decoding="async" className="h-full w-full object-cover"/>
          </button>)}
        </div>
        {screenshots.length>6 && !showAllScreenshots?<button type="button" aria-label="View all images" className="mt-2 flex items-center gap-2 text-muted-foreground hover:text-foreground" onClick={()=>setShowAllScreenshots(true)}><Images className="size-4"/>View all {screenshots.length}</button>:null}
      </div>:null}
      {fileOutputs.length===0?(screenshots.length===0?<button className="text-muted-foreground/70 hover:text-foreground" onClick={()=>request('create')}>Create a file or site</button>:null):(fullOutputs?fileOutputs:fileOutputs.slice(0,3)).map(artifact=><button key={artifact.id} disabled={!isCollectibleArtifactTarget(artifact.legacy_target)} title={artifact.legacy_target.exists===false?"File unavailable":artifact.path} data-resource-output="" className="flex w-full items-center gap-2 rounded-md py-1.5 text-left hover:bg-muted" onClick={()=>{
        const store=usePanelTabStore.getState();const existing=store.transcriptArtifactTargets[sessionId] ?? [];
        store.syncTranscriptArtifacts(sessionId,[...existing.filter(target=>target.id!==artifact.legacy_target.id),artifact.legacy_target]);
        store.openTab(sessionId,{id:artifact.legacy_target.id,type:'artifact',label:artifact.name,preview:artifact.legacy_target.preview});
        store.selectTab(sessionId,artifact.legacy_target.id);onReveal?.();
      }}><FileText className="size-4 shrink-0" /><span className="truncate">{artifact.name}</span></button>)}
      {!fullOutputs && fileOutputs.length>3?<button aria-label="View all outputs" className="mt-2 flex items-center gap-2 text-muted-foreground hover:text-foreground" onClick={()=>{
        const store=usePanelTabStore.getState();const id=`outputs:${sessionId}`;
        store.openTab(sessionId,{id,type:'outputs',label:'Outputs'});store.selectTab(sessionId,id);onReveal?.();
      }}><FileText className="size-4"/>View all</button>:null}
    </div>:null}
    {!fullSources && !fullOutputs ? <SessionSubagentsSection agents={subagents} onOpen={()=>{
      openSubagents(sessionId);onReveal?.();
    }}/> : null}
    {!fullSources && !fullOutputs && processes?.some(process=>process.status==='running')?<div className="border-t border-border pt-3"><h3 className="mb-2 text-muted-foreground">Running</h3>{processes.filter(process=>process.status==='running').map(process=><button type="button" key={process.itemId} title={process.command} className="flex w-full items-center gap-2 rounded-md py-1.5 text-left hover:bg-muted" onClick={()=>{openProcessOutput(sessionId,process);onReveal?.();}}><Terminal className="size-4 shrink-0"/><span className="min-w-0 flex-1 truncate">{processName(process)}</span><span role="img" aria-label="Running" className="me-1 size-[7px] shrink-0 rounded-full bg-studio-success"/></button>)}</div>:null}
    {!fullOutputs ? <div className="border-t border-border pt-3"><div className="mb-2 flex items-center justify-between"><h2 className="text-muted-foreground">Sources</h2><Button size="icon-sm" variant="ghost" aria-label="Attach source files" onClick={()=>request('attach')}><Plus className="size-[18px]" /></Button></div>
      {resources.sources.length===0?<p className="text-muted-foreground/70">No sources yet</p>:(fullSources?resources.sources:resources.sources.slice(0,3)).map(source=><button key={source.id} data-resource-source="" title={source.value && !/^(data:|blob:)/.test(source.value) ? source.value : source.label} disabled={!sourceAvailable(source)} onClick={()=>openSource(source)} className="flex w-full items-center gap-2 rounded-md py-1.5 text-left hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent">
        {inlineImage(source)?<img src={source.value} alt="" className="size-[18px] shrink-0 rounded-[3px] border border-border object-cover"/>:(source.kind==='url'||source.kind==='web')?<Globe className="size-4 shrink-0"/>:source.kind==='tool'?<Link className="size-4 shrink-0"/>:<FileText className="size-4 shrink-0"/>}<span className="truncate">{source.label}</span>
      </button>)}
      {!fullSources && resources.sources.length>0?<button aria-label="View all sources" className="mt-2 flex items-center gap-2 text-muted-foreground hover:text-foreground" onClick={()=>{
        const store=usePanelTabStore.getState();const id=`sources:${sessionId}`;
        store.openTab(sessionId,{id,type:'sources',label:'Sources'});store.selectTab(sessionId,id);onReveal?.();
      }}><Link className="size-4"/>View all</button>:null}
    </div>:null}
    <ToolImageViewer images={screenshots} index={screenshotIndex} onIndexChange={setScreenshotIndex} onClose={()=>setScreenshotIndex(null)} sessionId={sessionId} />
  </section>;
}
