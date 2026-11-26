import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

test('project assignment is clear with or without optional courses', async () => {
  const server=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,server:{middlewareMode:true},appType:'custom',logLevel:'error'});
  try {
    const {BachelorProjectStatus}=await server.ssrLoadModule('/src/BachelorProject.jsx');
    const data={term:{season:'Winter',academicYear:'2026/2027'},bachelorProject:{season:'Winter'},eligibility:{status:'Eligible'},issues:[],companions:{total:0,core:0,humanities:0,hours:0},settlements:[],canAdd:false};
    const render=data=>renderToStaticMarkup(React.createElement(BachelorProjectStatus,{data}));
    const assigned=render(data);
    assert.match(assigned,/Bachelor project assigned/);
    assert.match(assigned,/Winter 2026\/2027/);
    assert.doesNotMatch(assigned,/<table|No records to show|Add bachelor project|Taking the project on its own|No additional courses are selected|Open draft schedule/);
    assert.ok(assigned.indexOf('Bachelor project assigned')<assigned.indexOf('Courses alongside the project'));
    const unassigned=render({...data,bachelorProject:null,canAdd:true});
    assert.match(unassigned,/Bachelor project not assigned yet/);
    assert.match(unassigned,/Add bachelor project/);
    assert.doesNotMatch(unassigned,/Taking the project on its own|Assignment confirmed|Courses alongside the project/);
    const withCourse=render({...data,companions:{total:1,core:1,humanities:0,hours:4},settlements:[{courseId:'1',code:'CSEN701',name:'Course',category:'core',creditHours:4,requestStatus:'Pending',settlementStatus:'Pending',activated:false}]});
    assert.match(withCourse,/class="bp-companion-cards"/);
    assert.match(withCourse,/CSEN701/);
    assert.match(withCourse,/Awaiting approval or settlement/);
    assert.match(withCourse,/Bachelor project assigned/);
    assert.doesNotMatch(withCourse,/Taking the project on its own/);
  } finally {await server.close();}
});
