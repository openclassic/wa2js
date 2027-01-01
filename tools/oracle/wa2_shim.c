#define COBJMACROS
#include <windows.h>
#include <d3d9.h>
#include <stdio.h>
#include <stdarg.h>
static HANDLE logh;
static LARGE_INTEGER freq;
static void trace(const char *fmt,...){
 char buf[512]; LARGE_INTEGER t;QueryPerformanceCounter(&t);
 int n=sprintf(buf,"%lld %lu ",t.QuadPart*1000000/freq.QuadPart,GetCurrentThreadId());
 va_list ap;va_start(ap,fmt);n+=vsnprintf(buf+n,sizeof(buf)-n-2,fmt,ap);va_end(ap);
 buf[n++]='\n';DWORD out;WriteFile(logh,buf,n,&out,NULL);
}
#define FIELD(o,n) (*(DWORD*)((BYTE*)(o)+n))
// Replace a short range in the private in-memory 1001 script after MS and
// SetTimeMode. SCall still loads the original CATCH archive and child VM.
// String slots in the pinned 1001 bank: 82 CATCH, 4 sepia.AMP, 81 empty.
#define INT(x) 5,3,x
#define CALL(x) 4,x,6,30
#define CARD(x) 3,82,INT(x),CALL(1)
#define HOLD INT(45),INT(0),INT(0),CALL(194)
#define PLATE INT(1),INT(1060),INT(1),INT(0),INT(0),INT(0),INT(0),5,4,1151336448,5,4,1144258560,CALL(146)
static const DWORD program[]={
 CARD(0), CARD(1), CARD(100), CARD(101), CARD(102),
 INT(0),INT(0),CALL(171),3,4,INT(0),CALL(172),PLATE,HOLD,
 3,81,INT(0),CALL(172),INT(255),INT(0),CALL(171),
 INT(2),CALL(170),PLATE,
 INT(2),INT(1216),INT(1),INT(0),INT(0),INT(15),INT(256),INT(128),CALL(154),HOLD,
 INT(30),INT(30),INT(255),INT(255),INT(255),CALL(152),HOLD,
 INT(6000),INT(0),INT(0),CALL(194)
};
static BOOL fixtures;
static DWORD card, elapsed, timer;
static const DWORD labels[]={0,1,100,101,102};
static int __attribute__((fastcall)) command(void *v){
 DWORD pc=FIELD(v,0x8cac);
 if(!FIELD(v,0x8b34)){
 DWORD op=FIELD(FIELD(v,0x810),pc);
 trace("cmd %lx %lu",pc,op);
 if(fixtures){
  if(op==1){card++;elapsed=timer=0;}
  if(op==207)timer=FIELD(v,0xa0b4+8*64);
  if(op==173)trace("weather %lu %lu",card,FIELD(((void*(*)(void))0x47ba05)(),0x14));
  if(op==165||op==166||op==158||op==195)trace("cue %lu %lu %lu",card,elapsed,op);
 }
 if(pc==0x101c||pc==0x1254)trace("mix %lu %lu %lu %lu",FIELD(0x4be02c,0),FIELD(0x4be030,0),FIELD(0x4be034,0),FIELD(0x4be038,0));
 }
 return ((int(__attribute__((thiscall)) *)(void*))0x453d30)(v);
}
static void extra(void){
 DWORD old;BYTE *p=(void*)0x4542bb;
 if(*p==0xe8&&FIELD(p,1)==0x453d30-0x4542c0){
 VirtualProtect(p,5,PAGE_EXECUTE_READWRITE,&old);FIELD(p,1)=(DWORD)command-0x4542c0;VirtualProtect(p,5,old,&old);
 FlushInstructionCache(GetCurrentProcess(),p,5);
 }
 char *start=(char*)0x4a1bac;
 if(GetEnvironmentVariableA("WA2_CC",NULL,0)&&!strcmp(start,"1001")){
 VirtualProtect(start,4,PAGE_READWRITE,&old);*start='2';VirtualProtect(start,4,old,&old);trace("select 2001");
 }
}
static HANDLE (WINAPI *real_openPak)(LPCSTR,DWORD,DWORD,LPSECURITY_ATTRIBUTES,DWORD,DWORD,HANDLE);
static HANDLE WINAPI openPak(LPCSTR name,DWORD a,DWORD b,LPSECURITY_ATTRIBUTES c,DWORD d,DWORD e,HANDLE f){
 HANDLE h=real_openPak(name,a,b,c,d,e,f);
 DWORD err=GetLastError();
 if(name && strlen(name)>4&&!_stricmp(name+strlen(name)-4,".pak"))trace("pak %p %.80s",h,name);
 SetLastError(err);return h;
}
static DWORD (WINAPI *real_seek)(HANDLE,LONG,PLONG,DWORD);
static DWORD WINAPI seek(HANDLE h,LONG n,PLONG high,DWORD whence){
 DWORD pos=real_seek(h,n,high,whence),err=GetLastError();
 if(!whence&&pos>0)trace("seek %p %lu",h,pos);
 SetLastError(err);return pos;
}

// Select an update within a blocking LSCR command. A skipped Present
// is labelled with the actual tick displayed, never the requested tick.
static DWORD render_pc, render_tick;
static char render_scene[5];
static BOOL render_test;
static int __attribute__((fastcall)) update(void *vm){
 void *v=vm;
 while(FIELD(v,0xd044))v=(void*)FIELD(v,0xd044);
 if(render_test){
  DWORD pc=FIELD(v,0x8cac);
  if(fixtures){
   if(pc==0x1c&&!strcmp((char*)v+0xcef8,"1001"))memcpy((void*)(FIELD(v,0x810)+0x94),program,sizeof program);
   if(!_stricmp((char*)v+0xcef8,"catch"))elapsed++;
  }
  if(render_pc!=pc){render_pc=pc;render_tick=0;}
  render_tick++;
  memcpy(render_scene,(char*)v+0xcef8,4);
 }
 trace("vm %.24s %lx %lu %lu",(char*)v+0xcef8,FIELD(v,0x8cac),FIELD(v,0x8b3c),FIELD(v,0x8b34));
 return ((int(__attribute__((thiscall)) *)(void*))0x454170)(vm);
}
static void probe(void){
 BYTE *p=(void*)0x41879d;DWORD old;
 if(*p!=0xe8||FIELD(p,1)!=0x454170-0x4187a2)return;
 VirtualProtect(p,5,PAGE_EXECUTE_READWRITE,&old);FIELD(p,1)=(DWORD)update-0x4187a2;VirtualProtect(p,5,old,&old);
 FlushInstructionCache(GetCurrentProcess(),p,5);
}
static LONG value;
static HRESULT WINAPI sink(void *o,LONG v){value=v;return 0;}
static void vectors(void){
 DWORD obj[16]={0},node[32]={0},table[20]={0},com=(DWORD)table;
 table[7]=table[15]=(DWORD)sink;node[20]=(DWORD)&com;
 for(int i=0;i<=256;i++){
 obj[4]=(DWORD)&com;
 ((int(__attribute__((thiscall)) *)(void*,int))0x44bc00)(obj,i);
 int a=value;
 obj[4]=(DWORD)node;
 ((void(__attribute__((thiscall)) *)(void*,int,int,int))0x45fc10)(obj,0,i,10);
 trace("vector %d %d %ld",i,a,value);
 }
}

static void patch(void **slot,void *hook,void **orig){
 DWORD prot;if(*slot==hook)return;
 if(*orig && *orig!=*slot){trace("variant %p",*slot);return;}
 if(!VirtualProtect(slot,4,PAGE_READWRITE,&prot))return;
 *orig=*slot;*slot=hook;VirtualProtect(slot,4,prot,&prot);
}
#define METHOD(o,i,name) patch(*(void***)(o)+(i),name,(void**)&real_##name)
#define CALLER __builtin_return_address(0)
typedef HRESULT (WINAPI *volfn)(void*,LONG);
static volfn real_volume;
static HRESULT WINAPI volume(void *o,LONG v){
 HRESULT hr=real_volume(o,v);trace("vol %p %ld %p %lx",o,v,CALLER,hr);return hr;
}
typedef HRESULT (WINAPI *playfn)(void*,DWORD,DWORD,DWORD);
static playfn real_play;
static HRESULT WINAPI play(void *o,DWORD a,DWORD b,DWORD c){
 trace("play %p %lu",o,c);return real_play(o,a,b,c);
}
typedef HRESULT (WINAPI *bufFn)(void*,DWORD*,void**,void*);
static bufFn real_buffer;
static HRESULT WINAPI buffer(void *o,DWORD *d,void **out,void *u){
 HRESULT hr=real_buffer(o,d,out,u);trace("buf %p %lu %lx %lx",SUCCEEDED(hr)?*out:0,d[2],d[1],hr);
 if(SUCCEEDED(hr)&&(d[1]&1)==0){METHOD(*out,15,volume);METHOD(*out,12,play);}
 return hr;
}
typedef HRESULT (WINAPI *dsFn)(void*,void**,void*);
static dsFn real_sound;
static HRESULT WINAPI sound(void *g,void **out,void *u){
 HRESULT hr=real_sound(g,out,u);trace("sound %lx",hr);
 if(SUCCEEDED(hr))METHOD(*out,3,buffer);return hr;
}
typedef HRESULT (WINAPI *presentFn)(void*,void*,void*,void*,void*);
// Opt-in pre-Present readback. Copy before Present discards the surface.
static unsigned frame, captures[32], capture_count;
static void readback(IDirect3DDevice9 *dev,RECT *src){
 IDirect3DSurface9 *back=NULL,*copy=NULL,*resolved=NULL;
 D3DSURFACE_DESC desc;
 D3DLOCKED_RECT lock;
 HRESULT hr=IDirect3DDevice9_GetBackBuffer(dev,0,0,D3DBACKBUFFER_TYPE_MONO,&back);
 if(FAILED(hr))goto done;
 hr=IDirect3DSurface9_GetDesc(back,&desc);
 if(FAILED(hr))goto done;
 trace("surface %u %u %d source %ld %ld %ld %ld",desc.Width,desc.Height,desc.Format,src?src->left:0,src?src->top:0,src?src->right:0,src?src->bottom:0);
 int x=src?src->left:0,top=src?src->top:0;
 if(x<0||top<0||(src&&(src->right-x!=1280||src->bottom-top!=720))||
    desc.Width<(UINT)x+1280||desc.Height<(UINT)top+720||
    (desc.Format!=D3DFMT_X8R8G8B8&&desc.Format!=D3DFMT_A8R8G8B8)){
  hr=E_INVALIDARG;goto done;
 }
 // GetRenderTargetData requires matching sizes and a non-MSAA source.
 // Resolve before readback, crop only after locking the system copy.
 if(desc.MultiSampleType!=D3DMULTISAMPLE_NONE){
  hr=IDirect3DDevice9_CreateRenderTarget(dev,desc.Width,desc.Height,desc.Format,D3DMULTISAMPLE_NONE,0,FALSE,&resolved,NULL);
  if(FAILED(hr))goto done;
  hr=IDirect3DDevice9_StretchRect(dev,back,NULL,resolved,NULL,D3DTEXF_NONE);
  if(FAILED(hr))goto done;
 }
 hr=IDirect3DDevice9_CreateOffscreenPlainSurface(dev,desc.Width,desc.Height,desc.Format,D3DPOOL_SYSTEMMEM,&copy,NULL);
 if(FAILED(hr))goto done;
 hr=IDirect3DDevice9_GetRenderTargetData(dev,resolved?resolved:back,copy);
 if(FAILED(hr))goto done;
 hr=IDirect3DSurface9_LockRect(copy,&lock,NULL,D3DLOCK_READONLY);
 if(FAILED(hr))goto done;
 char name[64];CreateDirectoryA("../frames",NULL);sprintf(name,"../frames/frame-%u.rgba",frame);
 FILE *file=fopen(name,"wb");
 if(!file)hr=E_FAIL;
 else{
  for(int y=0;y<720;y++){
   BYTE *pixel=(BYTE*)lock.pBits+(y+top)*lock.Pitch+x*4,row[1280*4];
   for(int i=0;i<1280*4;i+=4){
    row[i]=pixel[i+2];row[i+1]=pixel[i+1];row[i+2]=pixel[i];row[i+3]=255;
   }
   if(fwrite(row,1,sizeof row,file)!=sizeof row){hr=E_FAIL;break;}
  }
  if(fclose(file))hr=E_FAIL;
 }
 IDirect3DSurface9_UnlockRect(copy);
done:
 if(resolved)IDirect3DSurface9_Release(resolved);
 if(copy)IDirect3DSurface9_Release(copy);
 if(back)IDirect3DSurface9_Release(back);
 trace("capture %u %lx",frame,hr);
}
static presentFn real_present;
static HRESULT WINAPI present(void *o,void *a,void *b,void *c,void *d){
 ++frame;
 for(unsigned i=0;i<capture_count;i++)if(frame==captures[i]){readback(o,a);break;}
 if(render_test && render_tick){
  static DWORD last_pc,last_tick;
  DWORD interval=0,limit=0;
  if(fixtures){
   static DWORD index,previous;
   static const DWORD logo[]={35,100,180,275,0}, sky[]={72,150,230,330,405,480,0};
   if(previous!=card){index=0;previous=card;}
   const DWORD *targets=card<=2?logo:sky;
   if(card && card<=5 && targets[index] && elapsed>=targets[index]){
    trace("sample 3000 catch%lu %lu %lu %u",labels[card-1],targets[index++],elapsed,frame);
    trace("timer %lu",timer);
    readback(o,a);
   }
   if(render_pc==0x23c||render_pc==0x3c4||render_pc==0x410){interval=24;limit=24;}
  }
  if(!fixtures&&!strcmp(render_scene,"1001")){
   if(render_pc==0x2a8){interval=30;limit=120;}
   if(render_pc==0x3a4){interval=120;limit=120;}
  }
  if(!strcmp(render_scene,"2001")){
   if(render_pc==0xa98){interval=45;limit=135;}
   if(render_pc==0xc94){interval=180;limit=180;}
  }
  if(last_pc!=render_pc){last_pc=render_pc;last_tick=0;}
  if(interval && last_tick<limit && render_tick>=last_tick+interval){
   last_tick+=interval;
   if(render_pc==0x3a4){
    DWORD obj=0xab3fcc+0x44300;
    int slot=*(short*)(obj+0x3c);
    if(*(BYTE*)obj!=11)slot=*(short*)(0xa94032+128*(*(short*)(obj+0x36)));
    if(slot>=0)trace("pen %d %lu %lu %lu",slot,FIELD(0xa823b0+52*slot,24),FIELD(0xa391c8,0),FIELD(0xa391cc,0));
   }
   trace("sample %s %lx %lu %lu %u",fixtures?"3000":render_scene,render_pc,last_tick,render_tick,frame);
   readback(o,a);
  }
 }
 HRESULT hr=real_present(o,a,b,c,d);trace("present %p %lx",CALLER,hr);return hr;
}
typedef HRESULT (WINAPI *deviceFn)(void*,UINT,UINT,HWND,DWORD,void*,void**);
static deviceFn real_device;
static HRESULT WINAPI device(void *o,UINT a,UINT b,HWND w,DWORD flags,void *p,void **out){
 HRESULT hr=real_device(o,a,b,w,flags,p,out);trace("device %lx",hr);
 if(SUCCEEDED(hr))METHOD(*out,17,present);return hr;
}
typedef void *(WINAPI *d3dFn)(UINT);
static d3dFn real_d3d;
static void *WINAPI d3d(UINT sdk){
 void *o=real_d3d(sdk);trace("d3d %p",o);if(o)METHOD(o,16,device);return o;
}
static DWORD (WINAPI *real_clockMs)(void);
static DWORD WINAPI clockMs(void){
 DWORD t=real_clockMs();if((DWORD)CALLER!=0x44f132)trace("ms %p %lu",CALLER,t);return t;
}
static void hooks(void){
 BYTE *base=(BYTE*)GetModuleHandleA(NULL);
 IMAGE_NT_HEADERS *nt=(void*)(base+((IMAGE_DOS_HEADER*)base)->e_lfanew);
 IMAGE_IMPORT_DESCRIPTOR *d=(void*)(base+nt->OptionalHeader.DataDirectory[1].VirtualAddress);
 for(;d->Name;d++){
  void **iat=(void*)(base+d->FirstThunk);
  if(!d->OriginalFirstThunk)continue;
  DWORD *names=(void*)(base+d->OriginalFirstThunk);
  for(;*names;names++,iat++){
   if(*names==0x8000000b && !_stricmp((char*)base+d->Name,"dsound.dll"))patch(iat,sound,(void**)&real_sound);
   if(*names&0x80000000)continue;
   char *name=(char*)(base+*names+2);
#define HOOK(api,fn) if(!strcmp(name,api))patch(iat,fn,(void**)&real_##fn)
   HOOK("DirectSoundCreate",sound);
   HOOK("DirectSoundCreate8",sound);
   HOOK("timeGetTime",clockMs);
   HOOK("CreateFileA",openPak);HOOK("SetFilePointer",seek);
  }
 }
}
BOOL WINAPI DllMain(HINSTANCE h,DWORD reason,void *unused){
 if(reason==DLL_PROCESS_ATTACH){
  QueryPerformanceFrequency(&freq);
  logh=CreateFileA("trace.log",GENERIC_WRITE,FILE_SHARE_READ,0,CREATE_ALWAYS,0,0);
  trace("attach %p",GetModuleHandleA(NULL));hooks();probe();extra();
 }
 return TRUE;
}
IDirect3D9 *WINAPI Direct3DCreate9(UINT sdk){
 fixtures=GetEnvironmentVariableA("WA2_FIXTURES",NULL,0)!=0;
 render_test=GetEnvironmentVariableA("WA2_RENDER",NULL,0)!=0;
 char number[512]={0};
 if(GetEnvironmentVariableA("WA2_FRAME",number,sizeof number)<sizeof number)
  for(char *p=number;*p && capture_count<32;){
   char *end;
   unsigned n=strtoul(p,&end,10);
   if(!n || (*end && *end!=','))break;
   captures[capture_count++]=n;
   if(!*end)break;
   p=end+1;
  }
 real_d3d=(d3dFn)GetProcAddress(LoadLibraryA("wine-d3d9.dll"),"Direct3DCreate9");
 vectors();return real_d3d?d3d(sdk):NULL;
}
