// Stage sensitive values within rpcd; never put SSID/key in shell arguments.
import { cursor } from 'uci';
import { connect, error } from 'ubus';

function ensure(ok) {
    if (!ok) exit(1);
}
function profile_id(id) {
    return type(id) == 'string' && match(id, /^wifi[1-9][0-9]*$/);
}
function text_value(v) {
    return type(v) == 'string' && length(v) > 0 && !match(v, /[\r\n]/);
}
function station_matches(sta, values) {
    return sta && sta.network == values.network && sta.ssid == values.ssid &&
        sta.key == values.key && sta.encryption == values.encryption &&
        sta.bssid == null && sta.ieee80211w == values.ieee80211w;
}

let action = ARGV[0], sid = ARGV[1], target = ARGV[2], active = ARGV[3];
ensure(length(ARGV) == 4 && (action == 'stage' || action == 'verify'));
ensure(type(sid) == 'string' && match(sid, /^[0-9a-f]{32}$/));
ensure(profile_id(target) && profile_id(active) && target != active);
let ctx = cursor();
ensure(ctx != null);
let sta = ctx.get_all('wireless', 'mr_uplink');
let p = ctx.get_all('wireless', 'mr_saved_' + target);
let n = ctx.get_all('network', target);
let old = ctx.get_all('network', active);
ensure(sta && sta['.type'] == 'wifi-iface' && sta.device == 'radio0' &&
    sta.mode == 'sta' && sta.disabled != '1' && sta.wds != '1');
ensure(p && p['.type'] == 'mrprofile' && p.network == target &&
    text_value(p.ssid) && text_value(p.key) &&
    match(p.encryption || '', /^(psk2|psk2\+ccmp|sae|sae-mixed)$/));
ensure(p.ieee80211w == null || match(p.ieee80211w, /^[012]$/));
ensure(n && old && n['.type'] == 'interface' && old['.type'] == 'interface' &&
    n.proto == 'dhcp' && old.proto == 'dhcp' &&
    n.device == null && old.device == null && n.ifname == null && old.ifname == null &&
    n.disabled != '1' && old.disabled != '1');
let isolated = true;
ctx.foreach('wireless', 'wifi-iface', function(iface) {
    if (iface['.name'] == 'mr_uplink' || iface.disabled == '1') return true;
    if (iface.device == 'radio0' && iface.mode == 'sta') isolated = false;
    let nets = type(iface.network) == 'array' ? iface.network : split(iface.network || '', /\s+/);
    for (let i = 0; i < length(nets); i++)
        if (nets[i] == target || nets[i] == active) isolated = false;
    return true;
});
ensure(isolated);

let values = { network: target, ssid: p.ssid, key: p.key, encryption: p.encryption };
if (p.ieee80211w != null) values.ieee80211w = p.ieee80211w;

if (action == 'verify') {
    ensure(station_matches(sta, values) && n.auto == '1' && old.auto == '0');
    exit(0);
}
ensure(sta.network == active && sta.ssid != p.ssid && n.auto == '0' && old.auto != '0');
let bus = connect(null, 5);
ensure(bus != null);

function rpc(method, args) {
    args.ubus_rpc_session = sid;
    let result = bus.call('uci', method, args);
    ensure(!error(true));
    return result;
}
function set(config, section, data) {
    rpc('set', { config: config, section: section, values: data });
}
function get(config, section) {
    let r = rpc('get', { config: config, section: section });
    ensure(r && r.values);
    return r.values;
}

set('wireless', 'mr_uplink', values);
if (sta.bssid != null)
    rpc('delete', { config: 'wireless', section: 'mr_uplink', option: 'bssid' });
if (p.ieee80211w == null && sta.ieee80211w != null)
    rpc('delete', { config: 'wireless', section: 'mr_uplink', option: 'ieee80211w' });
set('network', active, { auto: '0' });
set('network', target, { auto: '1' });
// Check private rpcd delta view before allowing apply.
ensure(station_matches(get('wireless', 'mr_uplink'), values));
ensure(get('network', active).auto == '0' && get('network', target).auto == '1');
