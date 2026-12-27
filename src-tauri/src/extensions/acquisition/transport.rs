//! Credential-free request adapter for the exact public source hosts only.
//! Every hop validates URL and ALL DNS addresses, then pins the connection to
//! that answer set, disables ambient proxies and automatic redirects. No
//! keychain, gh/npm CLI, auth token, cookies, shell or arbitrary host URL.
use super::{invalid, Result, MAX_ARCHIVE};
use std::{future::Future, net::{IpAddr, SocketAddr}, time::Duration};
use tauri_plugin_http::reqwest::{header, redirect, Client, Url};

const API:&str="api.github.com";
const NPM:&str="registry.npmjs.org";
const ASSET:&str="release-assets.githubusercontent.com";
const DNS_TIMEOUT:Duration=Duration::from_secs(5);
const CONNECT_TIMEOUT:Duration=Duration::from_secs(5);
const REQUEST_TIMEOUT:Duration=Duration::from_secs(15);

#[derive(Debug,Clone)]
pub(super) struct Request{
    pub url:Url,
    pub accept:&'static str,
    pub max_bytes:usize,
    pub asset_redirect:bool,
}
pub(super) trait Transport:Sync{
    fn get(&self,request:Request)->impl Future<Output=Result<Vec<u8>>>+Send+'_;
}
fn guard_url(url:&Url,redirected:bool)->Result<()>{
    let host=url.host_str().unwrap_or_default();
    if url.as_str().len()>4096||url.scheme()!="https"||!url.username().is_empty()||url.password().is_some()
        ||url.port().is_some()||url.fragment().is_some()
        || (redirected && host!=ASSET)||(!redirected && !matches!(host,API|NPM))
        || (!redirected&&url.query().is_some()){
        return Err(invalid("Source request URL or redirect was refused."));
    }
    Ok(())
}
fn public_ip(ip:IpAddr)->bool{
    match ip{
        IpAddr::V4(v)=>{
            let [a,b,c,_]=v.octets();
            !(a==0||a==10||a==127||a>=224||(a==100&&(64..128).contains(&b))
                ||(a==169&&b==254)||(a==172&&(16..32).contains(&b))
                ||(a==192&&b==168)||(a==192&&b==0&&(c==0||c==2))
                ||(a==192&&b==88&&c==99)||(a==198&&(b==18||b==19))
                ||(a==198&&b==51&&c==100)||(a==203&&b==0&&c==113))
        }
        IpAddr::V6(v)=>{
            // Conservative globally routable unicast only. Refuse IPv4
            // mappings/NAT64, 6to4, special-use 2001::/23 and documentation.
            let s=v.segments();
            (s[0]&0xe000)==0x2000 && s[0]!=0x2002
                && !(s[0]==0x2001&&(s[1]<0x0200||s[1]==0x0db8))
                && !(s[0]==0x3fff&&(s[1]&0xf000)==0)
        }
    }
}
async fn resolve(host:&str)->Result<Vec<SocketAddr>>{
    let addresses=tokio::time::timeout(DNS_TIMEOUT,tokio::net::lookup_host((host,443))).await
        .map_err(|_|invalid("Plugin source DNS timed out."))?
        .map_err(|_|invalid("Plugin source DNS failed."))?;
    let mut answer=Vec::new();
    for address in addresses{
        if !public_ip(address.ip())||answer.len()>=32{
            return Err(invalid("Plugin source DNS returned a disallowed address."));
        }
        if !answer.contains(&address){answer.push(address);}
    }
    if answer.is_empty(){return Err(invalid("Plugin source DNS returned no public addresses."));}
    Ok(answer)
}
/// Not connected to preview IPC. A trusted host must first obtain explicit
/// acquisition consent for the user-selected source (no repo data is sent).
pub(super) struct HttpTransport;
impl Transport for HttpTransport{
    async fn get(&self,request:Request)->Result<Vec<u8>>{
        if request.max_bytes==0||request.max_bytes>MAX_ARCHIVE{return Err(invalid("Invalid source response limit."));}
        let mut url=request.url;
        for hop in 0..=2 {
            guard_url(&url,hop>0)?;
            let host=url.host_str().ok_or_else(||invalid("Missing plugin source host."))?.to_owned();
            let addresses=resolve(&host).await?;
            // Resolve the exact host to the already validated answer list for
            // this hop. TLS still verifies the original hostname. Fresh client
            // per hop prevents connection pool reuse from evading that binding.
            let client=Client::builder().no_proxy().no_gzip().no_brotli().no_deflate().no_zstd().redirect(redirect::Policy::none())
                .connect_timeout(CONNECT_TIMEOUT).timeout(REQUEST_TIMEOUT)
                .resolve_to_addrs(&host,&addresses)
                .user_agent(concat!("GitEverything-PluginHost/",env!("CARGO_PKG_VERSION")))
                .build().map_err(|_|invalid("Plugin source HTTP client unavailable."))?;
            let mut req=client.get(url.clone()).header(header::ACCEPT,request.accept)
                .header(header::ACCEPT_ENCODING,"identity");
            if host==API {req=req.header("X-GitHub-Api-Version","2026-03-10");}
            let mut response=req.send().await.map_err(|_|invalid("Plugin source request failed."))?;
            // Defense in depth: the authenticated connection must actually
            // terminate at one of the pinned public address/port pairs.
            if response.remote_addr().is_none_or(|a|!addresses.contains(&a)){
                return Err(invalid("Plugin source connection address was not verified."));
            }
            let code=response.status().as_u16();
            if matches!(code,301|302|303|307|308){
                if hop>=2||!request.asset_redirect{return Err(invalid("Plugin source redirect refused."));}
                let location=response.headers().get(header::LOCATION).and_then(|h|h.to_str().ok())
                    .ok_or_else(||invalid("Plugin source redirect missing location."))?;
                url=url.join(location).map_err(|_|invalid("Invalid plugin source redirect."))?;
                guard_url(&url,true)?;
                continue;
            }
            if code!=200{return Err(invalid("Plugin source HTTP request was not successful."));}
            if response.content_length().is_some_and(|len|len>request.max_bytes as u64){
                return Err(invalid("Plugin source response exceeds size limit."));
            }
            // Accept only uncompressed response transport; archive compression
            // is part of the pinned package bytes and validated separately.
            if response.headers().get(header::CONTENT_ENCODING).is_some_and(|v|v.to_str().ok()!=Some("identity")){
                return Err(invalid("Plugin source transport encoding refused."));
            }
            let mut data=Vec::new();
            while let Some(chunk)=response.chunk().await.map_err(|_|invalid("Plugin source body read failed."))?{
                if data.len().checked_add(chunk.len()).is_none_or(|n|n>request.max_bytes){
                    return Err(invalid("Plugin source response exceeds size limit."));
                }
                data.extend_from_slice(&chunk);
            }
            return Ok(data);
        }
        Err(invalid("Plugin source redirect refused."))
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn exact_hosts_and_public_addresses_only(){
        for value in ["http://api.github.com/x","https://api.github.com.evil.invalid/x","https://user@api.github.com/x",
            "https://api.github.com:8443/x","https://127.0.0.1/x","https://registry.npmjs.org/x?token=private",
            "https://release-assets.githubusercontent.com/x"]{
            assert!(guard_url(&Url::parse(value).unwrap(),false).is_err(),"{value}");
        }
        assert!(guard_url(&Url::parse("https://api.github.com/repos/example/plugin").unwrap(),false).is_ok());
        assert!(guard_url(&Url::parse("https://release-assets.githubusercontent.com/x?opaque=1").unwrap(),true).is_ok());
        assert!(guard_url(&Url::parse("https://registry.npmjs.org/x").unwrap(),true).is_err());
        for ip in ["127.0.0.1","10.0.0.1","169.254.169.254","100.64.0.1","192.0.2.1","198.18.0.1",
            "::1","::ffff:127.0.0.1","64:ff9b::a00:1","2002:7f00:1::","fc00::1","2001:db8::1"]{
            assert!(!public_ip(ip.parse().unwrap()),"{ip}");
        }
        assert!(public_ip("8.8.8.8".parse().unwrap()));
        assert!(public_ip("2606:4700::1111".parse().unwrap()));
    }
}
