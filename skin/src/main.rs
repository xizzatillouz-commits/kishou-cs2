macro_rules! t { ($s:literal) => { $s }; }
mod skins;
mod skins_legacy;
fn main() -> Result<(),String> {
 let args:Vec<_>=std::env::args().collect();
 if args.len()!=7 {return Err("expected input, output, steamid, start, end, JSON".into())}
 let range=vec![(args[4].parse().map_err(|_|"start")?,args[5].parse().map_err(|_|"end")?)];
 if args[2]=="scan"{
 let data=skins::scan_items(args[1].clone(),args[3].clone(),range)?;
 println!("{}",serde_json::to_string(&data).unwrap());
 }else{
 let plan=serde_json::from_str(&args[6]).map_err(|_|"skin plan")?;
 let n=skins::rewrite_skins(args[1].clone(),args[2].clone(),args[3].clone(),range,plan)?;
 if n==0{return Err("no matching items".into())}
 println!("{}",n);
 }
 Ok(())
}
