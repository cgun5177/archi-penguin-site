"use strict";
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();else root.cadLineStyle=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const name='BOUNDARY_DD',pattern=[1.8,-.5,0,-.5,0,-.5];
  function tables(rows,layers) {
    rows.push(0,'SECTION',2,'TABLES',0,'TABLE',2,'LTYPE',5,'A0',100,'AcDbSymbolTable',70,2);
    for(const [id,description,dashes] of [['CONTINUOUS','Solid line',[]],[name,'Dash dot dot',pattern]]) {
      rows.push(0,'LTYPE',5,id==='CONTINUOUS'?'A1':'A2',330,'A0',100,'AcDbSymbolTableRecord',100,'AcDbLinetypeTableRecord',2,id,70,0,3,description,72,65,73,dashes.length,40,dashes.reduce((n,x)=>n+Math.abs(x),0));
      for(const dash of dashes)rows.push(49,dash,74,0);
    }
    rows.push(0,'ENDTAB',0,'TABLE',2,'LAYER',5,'B0',100,'AcDbSymbolTable',70,layers.length);
    for(const [index,layer] of layers.entries())rows.push(0,'LAYER',5,(0xB1+index).toString(16),330,'B0',100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,layer,70,0,62,layer==='SITE_BOUNDARY'?1:7,6,layer==='SITE_BOUNDARY'?name:'CONTINUOUS');
    rows.push(0,'ENDTAB',0,'TABLE',2,'BLOCK_RECORD',5,'C0',100,'AcDbSymbolTable',70,2);
    for(const [handle,block] of [['C1','*Model_Space'],['C2','*Paper_Space']])
      rows.push(0,'BLOCK_RECORD',5,handle,330,'C0',100,'AcDbSymbolTableRecord',100,'AcDbBlockTableRecord',2,block);
    rows.push(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'BLOCKS');
    for(const [owner,begin,end,block] of [['C1','D0','D1','*Model_Space'],['C2','D2','D3','*Paper_Space']]) {
      rows.push(0,'BLOCK',5,begin,330,owner,100,'AcDbEntity',8,'0',100,'AcDbBlockBegin',2,block,70,0,10,0,20,0,30,0,3,block,1,'');
      rows.push(0,'ENDBLK',5,end,330,owner,100,'AcDbEntity',8,'0',100,'AcDbBlockEnd');
    }
    rows.push(0,'ENDSEC');
  }
  function boundaryDxf(data) {
    const boundaries=data.filter(entity=>entity.layer==='SITE_BOUNDARY');if(!boundaries.length)return null;
    const rows=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$INSUNITS',70,6,9,'$HANDSEED',5,'F000',0,'ENDSEC'];
    tables(rows,['0','SITE_BOUNDARY']);rows.push(0,'SECTION',2,'ENTITIES');
    for(const [index,entity] of boundaries.entries()) {
      rows.push(0,'LWPOLYLINE',5,(0xE0+index).toString(16),330,'C1',100,'AcDbEntity',8,'SITE_BOUNDARY',6,name,100,'AcDbPolyline',90,entity.outline.length,70,129);
      for(const p of entity.outline)rows.push(10,p.x,20,-p.y);
    }
    rows.push(0,'ENDSEC',0,'SECTION',2,'OBJECTS',0,'DICTIONARY',5,'C',330,'0',100,'AcDbDictionary',281,1,3,'ACAD_PLOTSTYLENAME',350,'E',
      0,'ACDBDICTIONARYWDFLT',5,'E',330,'C',100,'AcDbDictionary',281,1,3,'Normal',350,'F',100,'AcDbDictionaryWithDefault',340,'F',
      0,'ACDBPLACEHOLDER',5,'F',330,'E',0,'ENDSEC',0,'EOF');return rows.join('\r\n')+'\r\n';
  }
  return {name,pattern,tables,boundaryDxf};
});
