// Installed only by the explicit QA launcher, before any application models load.
function install(mongoose, config) {
    const id = value => String(value?._id || value || '');
    const permitted = new Set(['SummerRequestPeriod','SummerCourseListing','SummerCourseRequest','SummerRequestAccount','SummerRequestActivity','SummerNotificationEvent','Notification','RevokedToken','CourseOffering']);
    const blocked = () => { throw Object.assign(new Error('This QA runtime cannot modify protected project records.'), { status: 403 }); };
    async function offeringAllowed(doc, isNew, session) {
        if (isNew) return id(doc.term) === config.termId && config.courseIds.includes(id(doc.course)) && doc.isPublished !== true;
        if (config.originalOfferingIds.includes(id(doc))) return false;
        return Boolean(await mongoose.model('SummerCourseListing').exists({ period: config.periodId, offering: doc._id }).session(session || null));
    }
    mongoose.plugin(schema => {
        schema.pre('save', async function() {
            if (this.$isSubdocument) return; // The owning document enforces the write boundary.
            const name = this.constructor.modelName;
            if (!permitted.has(name)) blocked();
            if (name.startsWith('Summer') && (name === 'SummerRequestPeriod' ? id(this) !== config.periodId : id(this.period) !== config.periodId)) blocked();
            if (name === 'CourseOffering' && !await offeringAllowed(this, this.isNew, this.$session())) blocked();
            if (name === 'Notification' && (id(this.relatedEntityId) !== config.periodId || !config.studentUsers.includes(id(this.recipient)))) blocked();
        });
        schema.pre(['updateOne','updateMany','findOneAndUpdate','replaceOne','deleteOne','deleteMany','findOneAndDelete'], async function() {
            const name = this.model.modelName;
            if (!permitted.has(name)) blocked();
            if (name === 'SummerRequestPeriod') this.where({ _id: config.periodId });
            else if (name.startsWith('Summer')) this.where({ period: config.periodId });
            if (name === 'Notification') this.where({ relatedEntityType: 'SummerRequestPeriod', relatedEntityId: config.periodId, recipient: { $in: config.studentUsers } });
            if (name === 'CourseOffering') {
                const docs = await this.model.find(this.getFilter()).session(this.getOptions().session || null).lean();
                for (const doc of docs) if (!await offeringAllowed(doc, false, this.getOptions().session)) blocked();
                if (this.getOptions().upsert) blocked();
            }
        });
        schema.pre('insertMany', function(docs) {
            if (!permitted.has(this.modelName) || this.modelName === 'CourseOffering') blocked();
            if (this.modelName.startsWith('Summer') && docs.some(doc => (this.modelName === 'SummerRequestPeriod' ? id(doc) : id(doc.period)) !== config.periodId)) blocked();
            if (this.modelName === 'Notification' && docs.some(doc => id(doc.relatedEntityId) !== config.periodId || !config.studentUsers.includes(id(doc.recipient)))) blocked();
        });
        schema.pre('bulkWrite', function() { blocked(); });
    });
}
module.exports = { install };
