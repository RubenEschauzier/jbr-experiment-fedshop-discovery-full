"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ActorDerivedResourceDiscoverSeedDescriptions = void 0;
const bus_derived_resource_discover_1 = require("@comunica/bus-derived-resource-discover");
const context_entries_1 = require("@comunica/context-entries");
const core_1 = require("@comunica/core");
/**
 * A comunica Seed Descriptions Derived Resource Discover Actor.
 *
 * Takes up the descriptions of the pods a seed document may lie in when that document is read: the `.meta`
 * of every container above it, which the prefetch-derived-resources actor (`prefetchDescriptions`) started
 * fetching before traversal. A seed whose pod is otherwise only found through a link, such as
 * `void:inDataset`, then costs no round trip more than the seed itself.
 */
class ActorDerivedResourceDiscoverSeedDescriptions extends bus_derived_resource_discover_1.ActorDerivedResourceDiscover {
    mediatorDereferenceRdf;
    mediatorDerivedResourceDiscover;
    constructor(args) {
        super(args);
        this.mediatorDereferenceRdf = args.mediatorDereferenceRdf;
        this.mediatorDerivedResourceDiscover = args.mediatorDerivedResourceDiscover;
    }
    async test(action) {
        if (action.kind !== 'document' || !this.isSeed(action)) {
            return (0, core_1.failTest)(`${this.name} only takes up the descriptions of seed documents`);
        }
        return (0, core_1.passTestVoid)();
    }
    async run(action) {
        const discovered = [];
        for (const url of ActorDerivedResourceDiscoverSeedDescriptions.candidateDescriptions(action.url)) {
            // A description another document took up already is left to it
            const description = bus_derived_resource_discover_1.ActorDerivedResourceDiscover.takeUpDescription(url, this.name, action.context, this.mediatorDereferenceRdf, this.mediatorDerivedResourceDiscover);
            if (description) {
                discovered.push(description);
            }
        }
        return { discovered };
    }
    /**
     * Whether the document is one of the query's seeds: an untyped http(s) query source, as the prefetch
     * actor reads them. A typed source, such as a SPARQL endpoint, is no document.
     */
    isSeed(action) {
        const url = withoutFragment(action.url);
        return (action.context.get(context_entries_1.KeysInitQuery.querySourcesUnidentified) ?? []).some((source) => {
            if (typeof source === 'object' && source !== null && source.type !== undefined) {
                return false;
            }
            const value = typeof source === 'string' ? source : source?.value;
            return typeof value === 'string' && withoutFragment(value) === url;
        });
    }
    /**
     * The `.meta` of each container the document lies in, nearest first, as the prefetch actor guesses them.
     */
    static candidateDescriptions(document) {
        const url = new URL(document);
        const segments = url.pathname.split('/');
        // The last segment is the document itself, which is not a container
        segments.pop();
        const candidates = [];
        while (segments.length > 0) {
            candidates.push(`${url.origin}${segments.join('/')}/.meta`);
            segments.pop();
        }
        return candidates;
    }
}
exports.ActorDerivedResourceDiscoverSeedDescriptions = ActorDerivedResourceDiscoverSeedDescriptions;
function withoutFragment(url) {
    return url.split(/[#?]/u)[0];
}
