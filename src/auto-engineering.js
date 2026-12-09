import {motionProfileSummary,recommendedMotionDynamics} from './kinematics.js';
import {motionModelsFor} from './parameter-master.js';

export const standardMotorCandidates=Object.freeze([
 {id:'IEC-0.2',powerKw:.2,ratedTorqueNm:1.27,maxRpm:1500},
 {id:'IEC-0.4',powerKw:.4,ratedTorqueNm:2.55,maxRpm:1500},
 {id:'IEC-0.75',powerKw:.75,ratedTorqueNm:4.78,maxRpm:1500},
 {id:'IEC-1.5',powerKw:1.5,ratedTorqueNm:9.55,maxRpm:1500},
 {id:'IEC-2.2',powerKw:2.2,ratedTorqueNm:14,maxRpm:1500},
 {id:'IEC-3.7',powerKw:3.7,ratedTorqueNm:23.6,maxRpm:1500},
 {id:'IEC-5.5',powerKw:5.5,ratedTorqueNm:35,maxRpm:1500},
 {id:'IEC-7.5',powerKw:7.5,ratedTorqueNm:47.8,maxRpm:1500},
 {id:'IEC-11',powerKw:11,ratedTorqueNm:70,maxRpm:1500},
 {id:'IEC-15',powerKw:15,ratedTorqueNm:95.5,maxRpm:1500},
 {id:'IEC-18.5',powerKw:18.5,ratedTorqueNm:117.8,maxRpm:1500},
 {id:'IEC-22',powerKw:22,ratedTorqueNm:140.1,maxRpm:1500}
]);

export const standardCylinderCandidates=Object.freeze([
 {id:'ISO-CYL-20',boreMm:20,rodMm:8},{id:'ISO-CYL-25',boreMm:25,rodMm:10},{id:'ISO-CYL-32',boreMm:32,rodMm:12},{id:'ISO-CYL-40',boreMm:40,rodMm:16},{id:'ISO-CYL-50',boreMm:50,rodMm:20},{id:'ISO-CYL-63',boreMm:63,rodMm:20},{id:'ISO-CYL-80',boreMm:80,rodMm:25},{id:'ISO-CYL-100',boreMm:100,rodMm:32},{id:'ISO-CYL-125',boreMm:125,rodMm:40},{id:'ISO-CYL-160',boreMm:160,rodMm:50}
]);

export const equipmentDriveDefaults=Object.freeze({
 conveyor:Object.freeze({movingMassKg:80,mechanicalMaxSpeed:2.5,accelerationLimit:0.8,decelerationLimit:1,rollingResistance:0.03,wheelRadiusM:0.08,gearRatio:12,efficiency:0.85,serviceFactor:1.25}),
 sorter:Object.freeze({movingMassKg:120,mechanicalMaxSpeed:2.5,accelerationLimit:0.8,decelerationLimit:1,rollingResistance:0.03,wheelRadiusM:0.08,gearRatio:12,efficiency:0.85,serviceFactor:1.25}),
 processLine:Object.freeze({movingMassKg:100,mechanicalMaxSpeed:1.5,accelerationLimit:0.5,decelerationLimit:0.7,rollingResistance:0.04,wheelRadiusM:0.08,gearRatio:16,efficiency:0.82,serviceFactor:1.25})
});

const positive=(value,fallback)=>Math.max(1e-6,Number.isFinite(Number(value))?Number(value):fallback);
const rounded=value=>Number(value.toFixed(3));

export function solveMotionRequest(request){
 const distance=Math.max(0,Number(request.distance)||0),targetSpeed=positive(request.targetSpeed,.5),automatic=request.automatic!==false;
 const dynamics=automatic?recommendedMotionDynamics(distance,targetSpeed,request.rampShare):{acceleration:positive(request.acceleration,.8),deceleration:positive(request.deceleration,1)};
 const profile=motionProfileSummary(distance,{targetSpeed,...dynamics,motionProfile:'trapezoidal'});
 return{...request,distance,targetSpeed,requestedSpeed:targetSpeed,appliedSpeed:targetSpeed,...dynamics,profileType:profile.t2>1e-9?'trapezoidal':'triangular',peakSpeed:rounded(profile.peakSpeed),accelerationDistance:rounded(profile.s1),cruiseDistance:rounded(profile.s2),decelerationDistance:rounded(profile.s3),accelerationTime:rounded(profile.t1),cruiseTime:rounded(profile.t2),decelerationTime:rounded(profile.t3),totalTime:rounded(profile.total)};
}

const maximumLinearSpeedForRpm=({maxRpm,wheelRadiusM,gearRatio})=>positive(maxRpm,1500)/positive(gearRatio,12)*2*Math.PI*positive(wheelRadiusM,.08)/60;

export function maximumDrivePayload(motor,{movingMassKg=0,acceleration=.8,targetSpeed=.5,inclineDeg=0,rollingResistance=.03,wheelRadiusM=.08,gearRatio=12,efficiency=.85,serviceFactor=1.25}={}){
 if(!motor)return{payloadKg:0,totalMassKg:0,limitingFactor:'no-motor'};
 const g=9.80665,angle=(Number(inclineDeg)||0)*Math.PI/180,a=positive(acceleration,.8),speed=positive(targetSpeed,.5),radius=positive(wheelRadiusM,.08),ratio=positive(gearRatio,12),eta=Math.max(.05,Math.min(1,Number(efficiency)||.85)),factor=Math.max(1,Number(serviceFactor)||1.25),resistancePerKg=g*Math.max(0,Number(rollingResistance)||0)*Math.cos(angle)+g*Math.sin(angle),forcePerKg=Math.max(1e-6,a+resistancePerKg),torqueForce=motor.ratedTorqueNm*ratio*eta/(radius*factor),powerForce=motor.powerKw*1000*eta/(speed*factor),torqueMass=Math.max(0,torqueForce/forcePerKg),powerMass=Math.max(0,powerForce/forcePerKg),totalMassKg=Math.min(torqueMass,powerMass),limitingFactor=torqueMass<=powerMass?'기동 토크':'연속 출력';
 return{payloadKg:rounded(Math.max(0,totalMassKg-Math.max(0,Number(movingMassKg)||0))),totalMassKg:rounded(totalMassKg),torqueMassKg:rounded(torqueMass),powerMassKg:rounded(powerMass),limitingFactor};
}

const residualPercent=(actual,expected)=>Math.abs(Number(actual)-Number(expected))/Math.max(1e-9,Math.abs(Number(expected)))*100;

export function verifyDriveRoundTrip(motor,conditions={},motion=null){
 if(!motor)return{status:'review',verified:false,maxResidualPercent:null,checks:[],reasons:['선정 모터 없음']};
 const requirements=driveRequirements(conditions),capacity=maximumDrivePayload(motor,conditions),a=positive(conditions.acceleration,.8),speed=positive(conditions.targetSpeed,.5),mass=Math.max(0,Number(conditions.payloadKg)||0)+Math.max(0,Number(conditions.movingMassKg)||0),g=9.80665,angle=(Number(conditions.inclineDeg)||0)*Math.PI/180,resistancePerKg=g*Math.max(0,Number(conditions.rollingResistance)||0)*Math.cos(angle)+g*Math.sin(angle),expectedForce=Math.max(0,mass*(a+resistancePerKg)),radius=positive(conditions.wheelRadiusM,.08),ratio=positive(conditions.gearRatio,12),eta=Math.max(.05,Math.min(1,Number(conditions.efficiency)||.85)),factor=Math.max(1,Number(conditions.serviceFactor)||1.25),forceFromTorque=requirements.motorTorqueNm*ratio*eta/(radius*factor),speedFromRpm=requirements.motorRpm/ratio*2*Math.PI*radius/60,powerFromForce=requirements.forceN*speed/eta/1000*factor,capacityRequirements=driveRequirements({...conditions,payloadKg:capacity.payloadKg}),boundaryExpected=capacity.limitingFactor==='기동 토크'?motor.ratedTorqueNm:motor.powerKw,boundaryActual=capacity.limitingFactor==='기동 토크'?capacityRequirements.motorTorqueNm:capacityRequirements.powerKw,checks=[{key:'force',label:'질량·저항·가속도 → 구동력',residualPercent:residualPercent(requirements.forceN,expectedForce)},{key:'torque',label:'모터 토크 → 구동력 역산',residualPercent:residualPercent(forceFromTorque,requirements.forceN)},{key:'rpm',label:'모터 RPM → 선속도 역산',residualPercent:residualPercent(speedFromRpm,speed)},{key:'power',label:'구동력·속도 → 출력',residualPercent:residualPercent(requirements.powerKw,powerFromForce)},{key:'capacity',label:'선정 모터 → 최대 적재량 역산',residualPercent:residualPercent(boundaryActual,boundaryExpected)}];
 if(motion)checks.push({key:'distance',label:'가속·정속·감속 거리 합계',residualPercent:residualPercent((motion.accelerationDistance||0)+(motion.cruiseDistance||0)+(motion.decelerationDistance||0),motion.distance)});
 const maxResidualPercent=Math.max(...checks.map(check=>check.residualPercent)),marginOk=requirements.motorTorqueNm<=motor.ratedTorqueNm+1e-3&&requirements.powerKw<=motor.powerKw+1e-3&&requirements.motorRpm<=motor.maxRpm+1e-3,reasons=[];if(!marginOk)reasons.push('선정 모터 정격 초과');if(maxResidualPercent>.5)reasons.push(`정·역산 잔차 ${rounded(maxResidualPercent)}%`);
 return{status:reasons.length?'review':'verified',verified:reasons.length===0,maxResidualPercent:rounded(maxResidualPercent),checks:checks.map(check=>({...check,residualPercent:rounded(check.residualPercent)})),reasons,requirements,capacity};
}

export function loadedPayloadFor(item,unitPayloadKg=0){
 const p=item?.parameters||{},count=['conveyor','sorter','processLine'].includes(item?.type)?Math.max(1,Math.floor(Number(p.capacity)||1)):1;
 return{unitPayloadKg:Math.max(0,Number(unitPayloadKg)||0),loadCount:count,payloadKg:Math.max(0,Number(unitPayloadKg)||0)*count};
}

export function solveFlatDriveMotion(request,{payloadKg=0,movingMassKg=80,drive={},candidates=standardMotorCandidates}={}){
 const defaults=equipmentDriveDefaults[request.equipmentType]||equipmentDriveDefaults.conveyor,settings={...defaults,...drive},requestedSpeed=positive(request.targetSpeed,.5),mechanicalMaxSpeed=positive(settings.mechanicalMaxSpeed,defaults.mechanicalMaxSpeed),rpmMaxSpeed=Math.max(...candidates.map(motor=>maximumLinearSpeedForRpm({maxRpm:motor.maxRpm,wheelRadiusM:settings.wheelRadiusM,gearRatio:settings.gearRatio}))),appliedSpeed=Math.min(requestedSpeed,mechanicalMaxSpeed,rpmMaxSpeed),dynamics=request.automatic!==false?recommendedMotionDynamics(request.distance,appliedSpeed,request.rampShare):{acceleration:positive(request.acceleration,.8),deceleration:positive(request.deceleration,1)},accelerationLimit=Math.min(dynamics.acceleration,positive(settings.accelerationLimit,defaults.accelerationLimit)),decelerationLimit=Math.min(dynamics.deceleration,positive(settings.decelerationLimit,defaults.decelerationLimit));
 const automatic=request.automatic!==false;let selection=null;
 for(const motor of candidates){const requirements=driveRequirements({payloadKg,movingMassKg,acceleration:accelerationLimit,targetSpeed:appliedSpeed,...settings});if(motor.powerKw+1e-9>=requirements.powerKw&&motor.ratedTorqueNm+1e-9>=requirements.motorTorqueNm&&motor.maxRpm+1e-9>=requirements.motorRpm){selection={status:'selected',motor,requirements};break;}}
 if(!selection){const motor=candidates.at(-1),mass=Math.max(1,payloadKg+movingMassKg),g=9.80665,resistance=mass*g*Math.max(0,Number(settings.rollingResistance)||0),availableForce=motor.ratedTorqueNm*positive(settings.gearRatio,12)*Math.max(.05,Number(settings.efficiency)||.85)/(positive(settings.wheelRadiusM,.08)*Math.max(1,Number(settings.serviceFactor)||1.25)),torqueAcceleration=Math.max(.05,(availableForce-resistance)/mass),powerForce=motor.powerKw*1000*Math.max(.05,Number(settings.efficiency)||.85)/(Math.max(.01,appliedSpeed)*Math.max(1,Number(settings.serviceFactor)||1.25)),powerAcceleration=Math.max(.05,(powerForce-resistance)/mass),acceleration=Math.min(accelerationLimit,torqueAcceleration,powerAcceleration),motion=solveMotionRequest({...request,targetSpeed:appliedSpeed,automatic:false,acceleration,deceleration:Math.min(decelerationLimit,acceleration)}),conditions={payloadKg,movingMassKg,acceleration:motion.acceleration,targetSpeed:motion.peakSpeed,...settings},requirements=driveRequirements(conditions),capacity=maximumDrivePayload(motor,conditions),verification=verifyDriveRoundTrip(motor,conditions,motion);return{...motion,automatic,requestedSpeed,appliedSpeed,speedLimited:appliedSpeed<requestedSpeed-1e-9,limitReasons:flatDriveLimitReasons(requestedSpeed,appliedSpeed,mechanicalMaxSpeed,rpmMaxSpeed),payloadKg,movingMassKg,massKg:payloadKg+movingMassKg,motorSelection:{status:'limited',motor,requirements,maxPayloadKg:capacity.payloadKg,loadUtilization:capacity.payloadKg>0?rounded(payloadKg/capacity.payloadKg*100):0,limitingFactor:capacity.limitingFactor,verification},driveAssumptions:settings};}
 const motion=solveMotionRequest({...request,targetSpeed:appliedSpeed,automatic:false,acceleration:accelerationLimit,deceleration:decelerationLimit}),capacity=maximumDrivePayload(selection.motor,{movingMassKg,acceleration:motion.acceleration,targetSpeed:motion.peakSpeed,...settings});
 const verification=verifyDriveRoundTrip(selection.motor,{payloadKg,movingMassKg,acceleration:motion.acceleration,targetSpeed:motion.peakSpeed,...settings},motion);selection={...selection,maxPayloadKg:capacity.payloadKg,loadUtilization:capacity.payloadKg>0?rounded(payloadKg/capacity.payloadKg*100):0,limitingFactor:capacity.limitingFactor,verification};
 return{...motion,automatic,requestedSpeed,appliedSpeed,speedLimited:appliedSpeed<requestedSpeed-1e-9,limitReasons:flatDriveLimitReasons(requestedSpeed,appliedSpeed,mechanicalMaxSpeed,rpmMaxSpeed),payloadKg,movingMassKg,massKg:payloadKg+movingMassKg,motorSelection:selection,driveAssumptions:settings};
}

function flatDriveLimitReasons(requested,applied,mechanical,rpm){const reasons=[];if(requested>mechanical+1e-9)reasons.push(`설비 최고속도 ${mechanical.toFixed(2)}m/s`);if(requested>rpm+1e-9)reasons.push(`모터 RPM·감속비 한계 ${rpm.toFixed(2)}m/s`);if(applied>=requested-1e-9)reasons.push('제한 없음');return reasons;}

export function driveRequirements({payloadKg=0,movingMassKg=0,acceleration=.8,targetSpeed=.5,inclineDeg=0,rollingResistance=.03,wheelRadiusM=.08,gearRatio=12,efficiency=.85,serviceFactor=1.25}={}){
 const mass=Math.max(0,Number(payloadKg)||0)+Math.max(0,Number(movingMassKg)||0),g=9.80665,angle=(Number(inclineDeg)||0)*Math.PI/180,a=positive(acceleration,.8),speed=positive(targetSpeed,.5),radius=positive(wheelRadiusM,.08),ratio=positive(gearRatio,12),eta=Math.max(.05,Math.min(1,Number(efficiency)||.85)),factor=Math.max(1,Number(serviceFactor)||1.25);
 const rolling=mass*g*Math.max(0,Number(rollingResistance)||0)*Math.cos(angle),gravity=mass*g*Math.sin(angle),inertia=mass*a,forceN=Math.max(0,rolling+gravity+inertia),outputTorqueNm=forceN*radius,motorTorqueNm=outputTorqueNm/(ratio*eta)*factor,motorRpm=speed/(2*Math.PI*radius)*60*ratio,powerKw=forceN*speed/eta/1000*factor;
 return{massKg:rounded(mass),forceN:rounded(forceN),outputTorqueNm:rounded(outputTorqueNm),motorTorqueNm:rounded(motorTorqueNm),motorRpm:rounded(motorRpm),powerKw:rounded(powerKw),assumptions:{inclineDeg:Number(inclineDeg)||0,rollingResistance:Number(rollingResistance)||0,wheelRadiusM:radius,gearRatio:ratio,efficiency:eta,serviceFactor:factor}};
}

export function axisDriveRequirements(motion,{payloadKg=0,movingMassKg=0,drive={}}={}){
 const model=motion.model||'linear',empty=/empty|retract/.test(model),effectivePayload=empty?0:Math.max(0,Number(payloadKg)||0),mass=effectivePayload+Math.max(0,Number(movingMassKg)||0);
 if(model==='rotary'){
  const radius=positive(drive.rotaryRadiusM,.75),ratio=positive(drive.rotationGearRatio??drive.gearRatio,20),eta=Math.max(.05,Math.min(1,Number(drive.efficiency)||.85)),factor=Math.max(1,Number(drive.serviceFactor)||1.25),inertia=mass*radius*radius,angularAcceleration=positive(motion.acceleration,.5),angularSpeed=positive(motion.peakSpeed??motion.targetSpeed,.5),frictionTorque=Math.max(0,Number(drive.rotaryFrictionNm)||inertia*.02),outputTorqueNm=inertia*angularAcceleration+frictionTorque,motorTorqueNm=outputTorqueNm/(ratio*eta)*factor,motorRpm=angularSpeed*60/(2*Math.PI)*ratio,powerKw=outputTorqueNm*angularSpeed/eta/1000*factor;
  return{model,driveFamily:'rotary',operatingMode:'회전관성',massKg:rounded(mass),inertiaKgM2:rounded(inertia),outputTorqueNm:rounded(outputTorqueNm),motorTorqueNm:rounded(motorTorqueNm),motorRpm:rounded(motorRpm),powerKw:rounded(powerKw),assumptions:{rotaryRadiusM:radius,gearRatio:ratio,efficiency:eta,serviceFactor:factor,rotaryFrictionNm:rounded(frictionTorque)}};
 }
 const downward=/down-with-gravity/.test(model),pneumatic=['extend','retract'].includes(model),requirements=driveRequirements({payloadKg:effectivePayload,movingMassKg,acceleration:downward?motion.deceleration:motion.acceleration,targetSpeed:motion.peakSpeed,inclineDeg:downward?90:motion.inclineDeg,...drive});
 return{model,driveFamily:pneumatic?'pneumatic':'linear',operatingMode:downward?'하강 제동':empty?'빈 복귀':/loaded|up-with-gravity/.test(model)?'적재 구동':'구동',...requirements};
}

export function pneumaticRequirements({payloadKg=0,movingMassKg=0,acceleration=.8,frictionCoefficient=.08,externalForceN=0,serviceFactor=1.5}={}){
 const mass=Math.max(0,Number(payloadKg)||0)+Math.max(0,Number(movingMassKg)||0),factor=Math.max(1,Number(serviceFactor)||1.5),inertia=mass*positive(acceleration,.8),friction=mass*9.80665*Math.max(0,Number(frictionCoefficient)||0),requiredForceN=(inertia+friction+Math.max(0,Number(externalForceN)||0))*factor;
 return{massKg:rounded(mass),inertiaForceN:rounded(inertia),frictionForceN:rounded(friction),externalForceN:rounded(Math.max(0,Number(externalForceN)||0)),requiredForceN:rounded(requiredForceN),serviceFactor:factor};
}

export function selectStandardCylinder(requirements,{pressureBar=6,efficiency=.85,candidates=standardCylinderCandidates}={}){
 const pressurePa=positive(pressureBar,6)*1e5,eta=Math.max(.05,Math.min(1,Number(efficiency)||.85)),force=(boreMm,rodMm=0)=>pressurePa*Math.PI*((boreMm/1000)**2-(rodMm/1000)**2)/4*eta;
 const evaluated=candidates.map(candidate=>({...candidate,extendForceN:rounded(force(candidate.boreMm)),retractForceN:rounded(force(candidate.boreMm,candidate.rodMm))})),selected=evaluated.find(candidate=>candidate.extendForceN+1e-9>=requirements.requiredForceN&&candidate.retractForceN+1e-9>=requirements.requiredForceN);
 return selected?{status:'selected',cylinder:selected,requirements,pressureBar:positive(pressureBar,6),efficiency:eta,utilizationPercent:rounded(requirements.requiredForceN/Math.min(selected.extendForceN,selected.retractForceN)*100)}:{status:'no-candidate',cylinder:null,requirements,pressureBar:positive(pressureBar,6),efficiency:eta,utilizationPercent:null};
}

export function selectStandardMotor(requirements,candidates=standardMotorCandidates){
 const selected=candidates.find(motor=>motor.powerKw+1e-9>=requirements.powerKw&&motor.ratedTorqueNm+1e-9>=requirements.motorTorqueNm&&motor.maxRpm+1e-9>=requirements.motorRpm);
 return selected?{status:'selected',motor:selected,requirements}:{status:'no-candidate',motor:null,requirements};
}

export function engineeringChangeLog({equipmentId,parameter,before,after,cause,impact}){
 return{equipmentId,parameter,before,after,cause,action:`${parameter} ${before} → ${after}`,impact,createdBy:'AUTO_ENGINEERING'};
}

const request=(item,model,distance,targetSpeed,accelerationKey='acceleration',decelerationKey='deceleration',extra={})=>({equipmentId:item.id,equipmentType:item.type,model,distance,targetSpeed,automatic:item.parameters?.autoMotionTuning!==0,acceleration:item.parameters?.[accelerationKey],deceleration:item.parameters?.[decelerationKey],accelerationKey,decelerationKey,...extra});

export function motionRequestsFor(item,{cargoLengthM=1.2}={}){
 const p=item.parameters||{},cargo=Math.max(.01,Number(cargoLengthM)||1.2),requests=[];
 if(['conveyor','sorter'].includes(item.type))requests.push(request(item,'linear',Number(p.length)||5,Number(p.speed)||.5));
 else if(item.type==='processLine')requests.push(request(item,'linear',Number(p.pitch)||5,(Number(p.lineSpeed)||20)/60));
 else if(['agv','amr','shuttle'].includes(item.type)){requests.push(request(item,'receive',cargo,Number(p.receiveSpeed)||.4));requests.push(request(item,item.type==='shuttle'?'linear-travel':'drive',Number(p.shuttleDistance)||5,Number(p.travelSpeed)||1));requests.push(request(item,'transfer',cargo,Number(p.transferSpeed)||.4));}
 else if(item.type==='forklift'){requests.push(request(item,'loaded-forward',Number(p.travelDistance)||5,Number(p.speed)||1.5));requests.push(request(item,'empty-return',Number(p.travelDistance)||5,Number(p.returnSpeed)||Number(p.speed)||1.5));}
 else if(item.type==='forkingDevice'){const stroke=Number(p.strokeDistance)||1.5;requests.push(request(item,'loaded-forward',stroke,Number(p.receiveSpeed)||.5));requests.push(request(item,'empty-return',stroke,Number(p.transferSpeed)||.5));}
 else if(item.type==='lift'){const height=Number(p.liftHeight)||3;requests.push(request(item,'up-with-gravity',height,Number(p.liftSpeed)||.5,'acceleration','deceleration',{inclineDeg:90}));requests.push(request(item,'down-with-gravity',height,Number(p.downSpeed)||Number(p.liftSpeed)||.5,'acceleration','deceleration',{inclineDeg:-90}));}
 else if(['asrs','stackerCrane'].includes(item.type)){const horizontal=Math.max(.1,(Math.max(1,Number(p.columns)||1)-1)*(Number(p.columnPitch)||1.5)),vertical=Math.max(.1,(Math.max(1,Number(p.levels)||1)-1)*(Number(p.levelHeight)||1.5)),fork=Math.max(.01,Number(p.forkStroke)||.94);requests.push(request(item,'x-travel',horizontal,Number(p.travelSpeed)||2.5,'travelAcceleration','travelDeceleration'));requests.push(request(item,'z-up-with-gravity',vertical,Number(p.liftSpeed)||1,'liftAcceleration','liftDeceleration',{inclineDeg:90}));requests.push(request(item,'z-down-with-gravity',vertical,Number(p.downSpeed)||Number(p.liftSpeed)||1,'liftAcceleration','liftDeceleration',{inclineDeg:-90}));requests.push(request(item,'fork-loaded',fork,Number(p.forkSpeed)||.65,'forkAcceleration','forkDeceleration'));requests.push(request(item,'fork-empty',fork,Number(p.forkSpeed)||.65,'forkAcceleration','forkDeceleration'));}
 else if(item.type==='turntable'||item.equipmentRole==='turnConveyor'){const angle=Math.max(Math.PI/180,Math.abs(Number(p.rotationAngleDeg)||90)*Math.PI/180),duration=Math.max(.1,Number(p.rotationTime)||6),speed=1.5*angle/duration;if(item.equipmentRole==='turnConveyor')requests.push(request(item,'transfer',Number(p.length)||cargo,Number(p.speed)||.5));requests.push(request(item,'rotary',angle,speed,'rotationAcceleration','rotationDeceleration',{units:'rad'}));}
 else if(item.equipmentRole==='pneumatic'){const stroke=Math.max(.001,Number(p.strokeDistance)||.2),speed=Math.max(.01,Number(p.speed)||.2);requests.push(request(item,'extend',stroke,speed));requests.push(request(item,'retract',stroke,Number(p.returnSpeed)||speed));}
 return requests;
}

export function engineeringPreview(item,{payloadKg=0,movingMassKg,drive={}}={}){
 const defaults=equipmentDriveDefaults[item.type],effectiveMovingMass=Math.max(0,Number(movingMassKg??item.parameters?.movingMassKg??defaults?.movingMassKg??100)||0),requests=motionRequestsFor(item,drive),flatDrive=Boolean(defaults)&&item.parameters?.autoMotionTuning!==0,motions=requests.map(axis=>flatDrive?solveFlatDriveMotion(axis,{payloadKg,movingMassKg:effectiveMovingMass,drive}):solveMotionRequest(axis));if(!motions.length)return{equipmentId:item.id,motionModels:motionModelsFor(item),motions:[],motorSelection:null,changes:[]};
 if(flatDrive){const critical=motions.reduce((worst,current)=>(current.motorSelection?.requirements?.powerKw||0)>(worst.motorSelection?.requirements?.powerKw||0)?current:worst),changes=[];for(const motion of motions)for(const [key,valueKey] of [[motion.accelerationKey,'acceleration'],[motion.decelerationKey,'deceleration']]){const before=Number(item.parameters?.[key]),after=motion[valueKey];if(Number.isFinite(before)&&Math.abs(before-after)>1e-9&&!changes.some(log=>log.parameter===key))changes.push(engineeringChangeLog({equipmentId:item.id,parameter:key,before,after,cause:`${motion.model} 만재질량·운전저항·구동계 한계`,impact:`실제 최고속도 ${motion.peakSpeed.toFixed(3)}m/s · CT ${motion.totalTime.toFixed(3)}s`}));}return{equipmentId:item.id,motionModels:motionModelsFor(item),motions,motorSelection:critical.motorSelection,changes,payloadKg,movingMassKg:effectiveMovingMass};}
 if(item.equipmentRole==='pneumatic'){
  const criticalAcceleration=Math.max(...motions.map(motion=>motion.acceleration)),requirements=pneumaticRequirements({payloadKg,movingMassKg:effectiveMovingMass,acceleration:criticalAcceleration,frictionCoefficient:item.parameters?.frictionCoefficient,externalForceN:item.parameters?.externalForceN,serviceFactor:item.parameters?.pneumaticServiceFactor}),actuatorSelection=selectStandardCylinder(requirements,{pressureBar:item.parameters?.pressureBar,efficiency:item.parameters?.pneumaticEfficiency});
  return{equipmentId:item.id,motionModels:motionModelsFor(item),motions,motorSelection:null,actuatorSelection,changes:[],payloadKg,movingMassKg:effectiveMovingMass};
 }
 const requirements=motions.map(motion=>axisDriveRequirements(motion,{payloadKg,movingMassKg:effectiveMovingMass,drive})),critical=requirements.reduce((worst,current)=>current.powerKw>worst.powerKw?current:worst),envelope={...critical,model:'all-axis-envelope',powerKw:Math.max(...requirements.map(axis=>axis.powerKw)),motorTorqueNm:Math.max(...requirements.map(axis=>axis.motorTorqueNm)),motorRpm:Math.max(...requirements.map(axis=>axis.motorRpm))},motorSelection=selectStandardMotor(envelope),changes=[];
 for(const motion of motions)for(const [key,valueKey] of [[motion.accelerationKey,'acceleration'],[motion.decelerationKey,'deceleration']]){const before=Number(item.parameters?.[key]),after=motion[valueKey];if(Number.isFinite(before)&&Math.abs(before-after)>1e-9&&!changes.some(log=>log.parameter===key))changes.push(engineeringChangeLog({equipmentId:item.id,parameter:key,before,after,cause:`${motion.model} 실제 이동거리와 목표속도에 필요한 가감속 프로파일`,impact:`${motion.profileType} · CT ${motion.totalTime.toFixed(3)}s`}));}
 return{equipmentId:item.id,motionModels:motionModelsFor(item),motions,motorSelection:{...motorSelection,criticalRequirement:critical,axisRequirements:requirements},changes,payloadKg,movingMassKg:effectiveMovingMass};
}
