#include <unicorn/unicorn.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
typedef uint32_t U;
static uc_engine *uc;
#define TRY(x) do{uc_err e=(x);if(e){U ip=0;if(uc)uc_reg_read(uc,UC_X86_REG_EIP,&ip);fprintf(stderr,"%x %s %s\n",ip,#x,uc_strerror(e));exit(1);}}while(0)
static U rd(unsigned char *p){U n;memcpy(&n,p,4);return n;}
void load(char *path){
 FILE *f=fopen(path,"rb");if(!f)exit(2);
 fseek(f,0,SEEK_END);size_t n=ftell(f);rewind(f);
 unsigned char *buf=malloc(n);if(fread(buf,1,n,f)!=n)exit(2);fclose(f);
 unsigned char *pe=buf+rd(buf+60),*opt=pe+24,*sec=opt+(rd(pe+20)&65535);
 U base=rd(opt+28);
 if(rd(pe)!=0x4550||base!=0x400000||(rd(opt)&65535)!=267)exit(3);
 TRY(uc_open(UC_ARCH_X86,UC_MODE_32,&uc));
 TRY(uc_mem_map(uc,base,(rd(opt+56)+4095)&~4095,UC_PROT_ALL));
 TRY(uc_mem_write(uc,base,buf,rd(opt+60)));
 for(int i=0;i<(rd(pe+4)>>16);i++,sec+=40){
  U off=rd(sec+20),len=rd(sec+16);if(off+len>n)exit(4);
  if(len)TRY(uc_mem_write(uc,base+rd(sec+12),buf+off,len));
 }
 free(buf);TRY(uc_mem_map(uc,0x20000000,0x20000,UC_PROT_ALL));
}
static U mixer;
U run(U ip,U cx,U a,U b){
 U sp=0x2000f000,args[]={0x20000000,a,b,ip==0x4510a0?3:mixer},result;
 TRY(uc_mem_write(uc,sp,args,sizeof args));
 TRY(uc_reg_write(uc,UC_X86_REG_ESP,&sp));
 TRY(uc_reg_write(uc,UC_X86_REG_ECX,&cx));
 TRY(uc_emu_start(uc,ip,args[0],0,100000));
 TRY(uc_reg_read(uc,UC_X86_REG_EIP,&result));if(result!=args[0])exit(5);
 TRY(uc_reg_read(uc,UC_X86_REG_EAX,&result));return result;
}
void put(U addr,U val){TRY(uc_mem_write(uc,addr,&val,4));}
U get(U addr){U v;TRY(uc_mem_read(uc,addr,&v,4));return v;}
static void reg(int id,U v){TRY(uc_reg_write(uc,id,&v));}
static U pc(void){U ip;TRY(uc_reg_read(uc,UC_X86_REG_EIP,&ip));return ip;}
static void block(U start,U end){
 TRY(uc_emu_start(uc,start,end,0,10000));
 if(pc()!=end){fprintf(stderr,"unexpected stop %x, expected %x\n",pc(),end);exit(8);}
}
static void scheduler(void){
 U sp=0x20008000;
 // Bypass the VM body, platform calls and FPS statistics only.
 put(0x40ad10,0x00c3c031); // xor eax,eax; ret (normal mode)
 TRY(uc_ctl_remove_cache(uc,0x40ad10,0x40ad70));
 for(int rate=30;rate<=60;rate+=30)
 for(int late=-3;late<=128;late++)
 for(int debt=0;debt<=2;debt++){
  reg(UC_X86_REG_ESP,sp);reg(UC_X86_REG_EBX,1000+late);
  reg(UC_X86_REG_EAX,1000);reg(UC_X86_REG_ESI,1);
  put(sp+28,rate);put(0xa3a388,1000);put(0xa3a374,debt);
  TRY(uc_emu_start(uc,0x418f15,0x418f7a,0,9));
  int due=pc()==0x418f7a, present=1;
  if(!due && pc()!=0x418f33 && pc()!=0x418f2b){fprintf(stderr,"gate %x\n",pc());exit(13);}
  if(due){
   reg(UC_X86_REG_ESI,0);
   TRY(uc_emu_start(uc,0x418f99,0x419048,0,8));
   present=pc()!=0x418fb9;
   if(present)block(pc(),0x419048);
   if(present)block(0x4190ae,0x4190c7);
  }
  printf("s %d %d %d %d %d %u %u\n",rate,late,debt,due,present,get(0xa3a388),get(0xa3a374));
 }
}
static void adjacent(void){
 U sp=0x20008000;
 for(int ch=0;ch<2;ch++)
 for(int handle=-1;handle<=1;handle++)
 for(int chr=97;chr<=98;chr++)
 for(int saved=0;saved<=80;saved+=80)
 for(int vol=0;vol<=256;vol+=128){
  U off=56*ch;
  reg(UC_X86_REG_ESP,sp);reg(UC_X86_REG_ESI,off);put(sp+0x31c,ch);
  put(off+0xa39100,handle);put(off+0xa390cc,98);put(off+0xa39104,chr);
  put(off+0xa39110,vol);put(off+0xa39128,saved);put(off+0xa3912c,0);
  put(off+0xa39124,-1);
  block(0x40f1df,0x40f247);
  printf("a %d %d %d %d %u %d\n",handle,chr,vol,saved,get(off+0xa39128),(int)get(off+0xa39124));
 }
}
#include "vm.h"
int main(int argc,char **argv){
 if(argc!=4)return 1;load(argv[1]);
 U obj=0x20010000,node=obj+256,com=node+256,vt=com+256,stub=vt+256,res=stub+256;
 // mov eax,[esp+8]; mov [res],eax; ret 8
 unsigned char sink[]={0x8b,0x44,0x24,8,0xa3,0,0,0,0,0xc2,8,0};
 memcpy(sink+5,&res,4);TRY(uc_mem_write(uc,stub,sink,sizeof sink));
 put(com,vt);put(vt+0x1c,stub);put(vt+0x3c,stub);put(node+0x50,com);
 U cw=0x37f;TRY(uc_reg_write(uc,UC_X86_REG_FPCW,&cw));
 for(int i=0;i<=256;i++){
  put(obj+16,com);put(res,999);run(0x44bc00,obj,i,0);
  printf("b %d %d\n",i,(int)get(res));
  for(mixer=0;mixer<=10;mixer++){
   put(obj+16,node);put(res,999);run(0x45fc10,obj,0,i);
   printf("d %d %u %d\n",i,mixer,(int)get(res));
  }
 }
 FILE *script=fopen(argv[2],"rb");if(!script)return 9; unsigned char bytes[131072];size_t n=fread(bytes,1,sizeof bytes,script);fclose(script);
 U vm=0x20010000,base=0x21000000;TRY(uc_mem_map(uc,base,sizeof bytes,UC_PROT_ALL));TRY(uc_mem_write(uc,base,bytes,n));put(vm+0x810,base);put(vm+0x8cac,4);
 for(U i=4;i+4<=n;i+=4){
  U word=run(0x451050,vm,0,0);
  printf("r %u %u %u\n",i,word,get(vm+0x8cac));
 }
 int32_t xs[]={INT32_MIN,-1,0,1,1500,INT32_MAX};
 for(int i=0;i<6;i++)for(int j=0;j<6;j++)for(U op=8;op<=22;op++){
   // Faulting IDIV cases run in vm_batch with the interrupt hook.
   if((op==19||op==20)&&(!xs[j]||(xs[i]==INT32_MIN&&xs[j]==-1)))continue;
   put(base,op);put(vm+0x8cac,0);
   run(0x4510a0,vm,5,xs[i]);run(0x4510a0,vm,5,xs[j]);
   run(0x451a60,vm,0,0);
   U tmp=0x20002000;
   if(get(vm+0xa0b0)!=1||get(vm+0x8cac)!=4)return 11;
   run(0x451310,vm,tmp,0);
   if(get(vm+0xa0b0))return 12;
   printf("e %u %d %d %d\n",op,xs[i],xs[j],(int32_t)get(tmp+16));
 }
 for(U i=0;i<256;i++)for(U v=0;v<2;v++){
  put(0x521930+4*i,v);put(obj+0x18,i);
  run(0x455c40,0,obj,0);
  printf("f %u %u %u\n",i,v,get(obj+0x158));
 }
 vm_batch(argv[3]);adjacent();scheduler();uc_close(uc);
}
