const fs = require('fs');
const path = require('path');
const req = require('module').createRequire(path.resolve('backend/package.json'));
const mongoose = req('mongoose');
const env = req('dotenv').parse(fs.readFileSync('backend/.env'));
const Period = require('../backend/models/SummerRequestPeriod');
const { closeExpiredPeriods } = require('../backend/services/summerLifecycle');
(async () => {
  try {
    await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
    if (mongoose.connection.name !== 'test') throw new Error('Expected the inspected test database.');
    const id = '55943345cace08ba17d9c028';
    const before = await Period.findById(id).lean();
    if (!before || before.status !== 'REQUESTS_OPEN' || before.revision !== 11 || before.qaAudience?.students?.length !== 5) throw new Error('Period changed; inspect again.');
    const deadline = new Date(Date.now() - 60000);
    if (!(deadline > new Date(before.requestsOpen))) throw new Error('Deadline would precede opening.');
    const countBefore = await mongoose.connection.collection('summercourserequests').countDocuments({period:before._id});
    fs.writeFileSync('output/summer-before-requested-closure.json', JSON.stringify({before, changedAt:new Date(), newDeadline:deadline}, null, 2));
    const result = await Period.updateOne({_id:before._id,status:before.status,revision:before.revision}, {$set:{requestsClose:deadline},$inc:{revision:1}});
    if (result.modifiedCount !== 1) throw new Error('Concurrent change; no deadline updated.');
    await closeExpiredPeriods();
    const after = await Period.findById(id).lean();
    const countAfter = await mongoose.connection.collection('summercourserequests').countDocuments({period:before._id});
    console.log(JSON.stringify({status:after.status,requestsClose:after.requestsClose,revision:after.revision,requestCountBefore:countBefore,requestCountAfter:countAfter},null,2));
    if (after.status !== 'REQUESTS_CLOSED' || countBefore !== countAfter) throw new Error('Closure verification failed.');
  } finally { await mongoose.disconnect(); }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
