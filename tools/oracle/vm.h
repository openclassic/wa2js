// Step the native interpreter from dispatch through its automatic block
// unwinder. For boundary tests run the entire update, including child VMs.
#define VM 0x20010000u
#define CODE 0x21000000u
#define CHILD 0x22000000u
#define GLOBAL 0xbc1644u
#define CLOCK 0x20000100u
#define VAL(addr) get(VM+(addr))
static void fn(U id,U argc,U result){
 U desc=0xb93660+id*184;
 put(desc,argc);put(desc+4,result);
 for(U i=0;i<argc;i++)put(desc+8+i,3);
 if(id>=128)put(0xb92440+id*4,get(0x4c2610+(id-128)*4));
}
static void vm_stubs(void){
 // No DirectSound device. Keep the native SE slot reset on interruption.
 put(0x406770,0xc3);
 // Device clock, debug output, persistent flag file writes.
 put(0x4a137c,CLOCK);put(CLOCK,0xa1);put(CLOCK+1,CLOCK+8);put(CLOCK+5,0xc3);
 put(0x44c110,0xc3);put(0x44c080,0xc3);put(0x44c310,0xc3);
 // Single child allocation. The fixture supplies an already loaded label
 // directory instead of opening an archive. Use native entry/reset and return.
 put(0x475ae0,0xb8);put(0x475ae1,CHILD);put(0x475ae5,0xc3);
 put(0x417430,0x04c2c889);put(0x417434,0);
 // Clear the reload request as the native archive loader does at 45342D.
 unsigned char archive[]={0xc7,0x81,0x48,0xd0,0,0,0,0,0,0,0xc2,4,0};
 TRY(uc_mem_write(uc,0x453360,archive,sizeof archive));put(0x417550,0x000004c2);
 put(0x47534a,0xc3);put(0x450eb0,0xc3);put(0x450df0,0xc3);put(0x450e50,0xc3);
 TRY(uc_mem_map(uc,CHILD,0x20000,UC_PROT_ALL));
 // Heap imports for short, private string fixtures. Bump allocation.
 put(0x4a1074, CLOCK+16);put(CLOCK+16,0xc3);
 put(0x4a1078, CLOCK+24);put(CLOCK+24,0x00000cc2);
 put(0x4a10b4, CLOCK+32);
 // Seed the CRT locale object for the native byte-string comparison.
 unsigned char locale[]={0xc7,0x41,4,0,0x10,0,0x20,0xc6,0x41,12,0,0xc2,4,0};
 TRY(uc_mem_write(uc,0x4746ba,locale,sizeof locale));put(0x20001008,1);
 unsigned char alloc[]={0xa1,0x40,1,0,0x20,0x83,0x05,0x40,1,0,0x20,64,0xc2,12,0};
 TRY(uc_mem_write(uc,CLOCK+32,alloc,sizeof alloc));
 fn(0,2,3);fn(1,2,3);fn(2,1,3);fn(5,0,3);
 put(0xb93668,0x305);put(0xb93668+184,0x305);
 fn(140,2,3);fn(143,2,3);fn(168,2,3);
 fn(194,3,3);fn(195,0,3);fn(196,1,3);fn(198,1,3);fn(199,2,3);fn(236,4,3);
}
// Report actual #DE faults at the four signed division sites.
static int divide_fault;
static void interrupt(uc_engine *engine,U number,void *data){
 U ip=pc();
 if(number || (ip!=0x451bca && ip!=0x451bdc && ip!=0x451e9f && ip!=0x451eb3)){
  fprintf(stderr,"Unexpected interrupt %u at %x\n",number,ip);exit(16);
 }
 divide_fault=1;
 TRY(uc_emu_stop(engine));
}
static void vm_batch(const char *path){
 FILE *in=fopen(path,"rb");if(!in)exit(14);
 vm_stubs();
 uc_context *initial;
 TRY(uc_context_alloc(uc,&initial));
 TRY(uc_context_save(uc,initial));
 uc_hook hook;
 TRY(uc_hook_add(uc,&hook,UC_HOOK_INTR,interrupt,NULL,1,0));
 U h[5],words[512],seq=0,ops=0,controls=0;
 static unsigned char zero[0xd190];
 while(fread(h,4,1,in)){
  if(fread(h+1,4,4,in)!=4)exit(15);
  U count=h[0],steps=h[1],whole=h[2],type=h[3];
  if(count>512||steps>512||fread(words,4,count,in)!=count)exit(15);
  TRY(uc_mem_write(uc,VM,zero,sizeof zero));
  TRY(uc_mem_write(uc,CHILD,zero,sizeof zero));
  TRY(uc_mem_write(uc,CODE,words,count*4));
  put(VM+0x810,CODE);put(VM+0x80c,2);
  put(VM+8,1);put(VM+12,7);put(VM+0x40c,128);
  put(CHILD+8,1);put(CHILD+12,7);put(CHILD+0x40c,128);put(CHILD+0x810,CODE);
  put(CLOCK+64,CHILD+0x10000);
  put(VM+0x814,CLOCK+80);put(VM+0x818,CLOCK+88);
  put(CLOCK+80,0x6261);put(CLOCK+88,0x6463);
  put(GLOBAL,type);put(GLOBAL+4,0);put(GLOBAL+8,0);put(GLOBAL+12,0);
  put(0x4be028,1);put(0x4be024,1);put(0x5e7360,1);
  put(0x4be00c,1);put(0x4c2240,0);put(0xa391e8,0);put(0x4be048,1);
  put(0xa39788,h[4]&1);put(0xa397b0,(h[4]>>1)&1);
  put(0x4be070,0);put(0xa391ac,0);put(0x521930+4*7,0);put(0x521930+4*99,0);
  for(U i=0;i<steps;i++){
   put(CLOCK+8,1000+20*i);
   put(0xa390c8,i<2?1:-1);put(0x5e7368,i<2?1:-1);
   U yielded=0;
   if(whole){
    run(0x454170,VM,0,0);
    TRY(uc_ctl_remove_cache(uc,0x454170,0x4543b4));
   }
   else{
    reg(UC_X86_REG_ESP,0x2000f000);reg(UC_X86_REG_ESI,VM);reg(UC_X86_REG_EBX,0);
    if(!VAL(0x8b34)){
     U addr=CODE+VAL(0x8cac);
     if(addr<CODE||addr+8>CODE+4*count)exit(18);
     U tag=get(addr),arg=get(addr+4);
     if(tag==6 && arg<=30)ops|=1u<<arg;
     if(tag==0 && arg<=16)controls|=1u<<arg;
    }
    divide_fault=0;
    TRY(uc_emu_start(uc,0x454220,0x454332,0,10000));
    if(divide_fault){
     TRY(uc_context_restore(uc,initial));
     printf("v %u %u %u 4294967295\n",seq,i,VAL(0x8cac));
     break;
    }
    if(pc()!=0x454332)exit(17);
    TRY(uc_reg_read(uc,UC_X86_REG_EBX,&yielded));
   }
   U depth=VAL(0xa0b0),top=VM+0x8cb0+20*depth,tag=depth?get(top):0;
   U kind=depth?get(top+4):0,value=depth?get(top+(tag==5&&kind==4?12:16)):0;
   if(tag==5&&kind==5)value=get(get(top+8));
   U global=type==1?(get(GLOBAL)>>8)&255:type==2?get(GLOBAL)>>16:get(GLOBAL+(type==4?8:4));
   if(type==5)global=get(GLOBAL+12)?get(get(GLOBAL+12)):0;
   printf("v %u %u %u %u %u %u %u %u %u %u %u %u %u %u %u %u %u %u %u %u %u",
     seq,i,VAL(0x8cac),depth,tag,kind,value,VAL(0xcef4),VAL(0x80c),VAL(0x8b34),
     global,VAL(0xa0b4),VAL(0xa0b4+4*31),VAL(0xa734),get(0x521930+28),get(0x521930+396),
     VAL(0xd044)!=0,VAL(0xd044)?get(CHILD+0x8cac):0,VAL(0xd044)?get(CHILD+0x80c):0,get(0x4be070),yielded!=0);
   if(VAL(0xd044))printf(" %u %u %u",get(CHILD+0x8b34),get(CHILD+0xa0b0),get(CHILD+0xa0b4));
   // Compare the rest of the stack too, including unresolved lvalues.
   for(U j=1;j<depth;j++){
    U p=VM+0x8cb0+20*j,t=get(p),k=get(p+4);
    U v=get(p+(t==5&&k==4?12:16));
    if(t==5&&k==5)v=get(get(p+8));
    printf(" %u %u %u",t,k,v);
   }
   putchar('\n');
  }
  seq++;
 }
 if(ferror(in))exit(15);
 if(ops!=0x7fffffff || controls!=0x1ffff){
  fprintf(stderr,"Incomplete dispatch coverage: operators=%08x controls=%08x\n",ops,controls);exit(19);
 }
 fclose(in);
 TRY(uc_hook_del(uc,hook));
 TRY(uc_context_free(initial));
}
