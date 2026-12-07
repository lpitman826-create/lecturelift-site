/* Pattern rules for text that changes: numbers, names, dates. Each rule is [pattern, function(m, L)].
   L.t(text) gives the Welsh for a piece of text, or null. Return null to leave the text alone. */
var DAY={Monday:'Dydd Llun',Tuesday:'Dydd Mawrth',Wednesday:'Dydd Mercher',Thursday:'Dydd Iau',Friday:'Dydd Gwener',Saturday:'Dydd Sadwrn',Sunday:'Dydd Sul'};
var DY={Mon:'Llun',Tue:'Maw',Wed:'Mer',Thu:'Iau',Fri:'Gwe',Sat:'Sad',Sun:'Sul'};
var MON={January:'Ionawr',February:'Chwefror',March:'Mawrth',April:'Ebrill',May:'Mai',June:'Mehefin',July:'Gorffennaf',August:'Awst',September:'Medi',October:'Hydref',November:'Tachwedd',December:'Rhagfyr'};
var MO={Jan:'Ion',Feb:'Chwef',Mar:'Maw',Apr:'Ebr',May:'Mai',Jun:'Meh',Jul:'Gorff',Aug:'Awst',Sep:'Medi',Sept:'Medi',Oct:'Hyd',Nov:'Tach',Dec:'Rhag'};
var R=[
];
