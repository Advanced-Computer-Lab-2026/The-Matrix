const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
test('offering details derive distinct student occupancy without writing cached counters', async () => {
    const module = {exports:{}};
    const schedules = [
        {student:'s1',courses:[{offering:'o1',selectedSlots:['a','a']}]},
        {student:'s1',courses:[{offering:'o1',selectedSlots:['a']}]},
        {student:'s2',courses:[{offering:'o1',selectedSlots:['a']}]},
    ];
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../services/offeringDetails.js'),'utf8'), {
        module, require: () => ({find: () => ({select: () => ({lean:async()=>schedules})})})
    });
    const original={_id:'o1',slots:[{_id:'a',maximumCapacity:3,assignedStudentCount:0},{_id:'b',maximumCapacity:4,assignedStudentCount:99}]};
    const [result] = await module.exports.offeringDetails([{_id:'o1',toObject:()=>structuredClone(original)}]);
    assert.equal(result.slots[0].assignedStudentCount,2);
    assert.equal(result.slots[0].remainingCapacity,1);
    assert.equal(result.slots[1].assignedStudentCount,0);
    assert.equal(result.slots[1].remainingCapacity,4);
    assert.equal(original.slots[1].assignedStudentCount,99);
    assert.equal((await module.exports.offeringDetails([])).length,0);
});
