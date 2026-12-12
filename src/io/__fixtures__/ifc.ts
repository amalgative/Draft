/**
 * IFC models with real geometry, because this machine has none.
 *
 * ## ⛔⛔ NOT ONE OF THE 19 IFC FILES ON THIS MACHINE HOLDS ANY GEOMETRY
 *
 * Measured 2026-09-19, over every `.ifc` found by a filesystem sweep: 16 are
 * ifcopenshell's part-21 conformance fixtures (9 of them deliberately
 * malformed) and 3 are property-set template libraries. A grep across all 19
 * for `IfcShapeRepresentation`, `IfcExtrudedAreaSolid`, `IfcPolyline`,
 * `IfcFacetedBrep`, `IfcPolygonalFaceSet`, `IfcTriangulatedFaceSet`,
 * `IfcCircle`, `IfcTrimmedCurve` and `IfcProductDefinitionShape` returns
 * **zero**. `ifcCorpus.test.ts` re-measures that claim rather than trusting
 * this note, because a measured absence decays silently.
 *
 * ⚠⚠ So these are GENERATED, by **ifcopenshell 0.8.4** — an independent
 * implementation that shares no code with Draft's reader, which is what makes
 * them an oracle rather than a mirror of whatever this importer happens to do.
 *
 * ⚠ **Their world-space extents were checked against ifcopenshell's own
 * geometry engine** (`ifcopenshell.geom`, `use-world-coords`), which resolves
 * the placement chain independently. Every expectation in `ifcImport.test.ts`
 * that names a coordinate was read off that engine's bounding boxes first, in
 * metres, and the test asserts them in the file's own units.
 *
 * ⚠ To regenerate: the script lives in the session scratchpad, not here — it
 * needs a flatpak FreeCAD to run and would be dead weight in the repository.
 * What matters for reading the tests is that these four files are not hand
 * written, and that a second implementation agrees about where their geometry
 * is.
 */


/**
 * Three walls, a slab and a column on a storey, in MILLIMETRES.
 *
 * ⚠ The interesting parts, in the order the reader meets them: a three-deep
 * placement chain (site → building → storey) that must COMPOSE rather than
 * take the innermost; two walls rotated 90° by their `RefDirection`, which is
 * the only thing that distinguishes them; a rectangle profile declared about
 * its own centre and offset by its `Position`, so a reader that ignores either
 * lands 2000 mm out; an arbitrary closed profile whose polyline repeats its
 * first point; and a circle profile, which becomes a circle entity rather than
 * a polygon.
 *
 * ⚠⚠ It also carries **5 property sets holding 10 properties**, which is the
 * population the import report must say it dropped.
 */
export const IFC_WALLS = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('','2026-09-19T10:56:39',(''),(''),'IfcOpenShell 0.8.0','IfcOpenShell 0.8.0','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#2=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#3=IFCUNITASSIGNMENT((#1,#2));
#4=IFCCARTESIANPOINT((0.,0.,0.));
#5=IFCDIRECTION((0.,0.,1.));
#6=IFCDIRECTION((1.,0.,0.));
#7=IFCAXIS2PLACEMENT3D(#4,#5,#6);
#8=IFCDIRECTION((0.,1.));
#9=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#7,#8);
#10=IFCPROJECT('3xKKNEMpL5F8a6sD_B5j$M',$,'Draft IFC fixture',$,$,$,$,(#9),#3);
#11=IFCCARTESIANPOINT((0.,0.,0.));
#12=IFCDIRECTION((0.,0.,1.));
#13=IFCDIRECTION((1.,0.,0.));
#14=IFCAXIS2PLACEMENT3D(#11,#12,#13);
#15=IFCLOCALPLACEMENT($,#14);
#16=IFCSITE('1qCCNr5XL8nfd2LBpkK5rE',$,'Site',$,$,#15,$,$,.ELEMENT.,$,$,$,$,$);
#17=IFCCARTESIANPOINT((1000.,0.,0.));
#18=IFCDIRECTION((0.,0.,1.));
#19=IFCDIRECTION((1.,0.,0.));
#20=IFCAXIS2PLACEMENT3D(#17,#18,#19);
#21=IFCLOCALPLACEMENT(#15,#20);
#22=IFCBUILDING('1UQ0JqmUvBmuKexHxIgfI5',$,'Building',$,$,#21,$,$,.ELEMENT.,$,$,$);
#23=IFCCARTESIANPOINT((0.,500.,0.));
#24=IFCDIRECTION((0.,0.,1.));
#25=IFCDIRECTION((1.,0.,0.));
#26=IFCAXIS2PLACEMENT3D(#23,#24,#25);
#27=IFCLOCALPLACEMENT(#21,#26);
#28=IFCBUILDINGSTOREY('2jvflp2QDBr9wpIOjLTI1I',$,'Level 0',$,$,#27,$,$,.ELEMENT.,$);
#29=IFCRELAGGREGATES('0SVpYcX4L1gvg8dGJ0fw_Y',$,$,$,#10,(#16));
#30=IFCRELAGGREGATES('1YcHbmMUvCPuvm5wlo2Svw',$,$,$,#16,(#22));
#31=IFCRELAGGREGATES('0v39kO4gD61R7FexVDl$tP',$,$,$,#22,(#28));
#32=IFCCARTESIANPOINT((2000.,0.));
#33=IFCDIRECTION((1.,0.));
#34=IFCAXIS2PLACEMENT2D(#32,#33);
#35=IFCRECTANGLEPROFILEDEF(.AREA.,'W0',#34,4000.,200.);
#36=IFCCARTESIANPOINT((0.,0.,0.));
#37=IFCDIRECTION((0.,0.,1.));
#38=IFCDIRECTION((1.,0.,0.));
#39=IFCAXIS2PLACEMENT3D(#36,#37,#38);
#40=IFCDIRECTION((0.,0.,1.));
#41=IFCEXTRUDEDAREASOLID(#35,#39,#40,2400.);
#42=IFCCARTESIANPOINT((0.,0.,0.));
#43=IFCDIRECTION((0.,0.,1.));
#44=IFCDIRECTION((1.,0.,0.));
#45=IFCAXIS2PLACEMENT3D(#42,#43,#44);
#46=IFCLOCALPLACEMENT(#27,#45);
#47=IFCSHAPEREPRESENTATION(#9,'Body','SweptSolid',(#41));
#48=IFCPRODUCTDEFINITIONSHAPE($,$,(#47));
#49=IFCWALL('1$5c$vy_fFkvij0gY5eEKh',$,'Wall 0',$,$,#46,#48,$,$);
#50=IFCCARTESIANPOINT((1500.,0.));
#51=IFCDIRECTION((1.,0.));
#52=IFCAXIS2PLACEMENT2D(#50,#51);
#53=IFCRECTANGLEPROFILEDEF(.AREA.,'W1',#52,3000.,200.);
#54=IFCCARTESIANPOINT((0.,0.,0.));
#55=IFCDIRECTION((0.,0.,1.));
#56=IFCDIRECTION((1.,0.,0.));
#57=IFCAXIS2PLACEMENT3D(#54,#55,#56);
#58=IFCDIRECTION((0.,0.,1.));
#59=IFCEXTRUDEDAREASOLID(#53,#57,#58,2400.);
#60=IFCCARTESIANPOINT((0.,0.,0.));
#61=IFCDIRECTION((0.,0.,1.));
#62=IFCDIRECTION((0.,1.,0.));
#63=IFCAXIS2PLACEMENT3D(#60,#61,#62);
#64=IFCLOCALPLACEMENT(#27,#63);
#65=IFCSHAPEREPRESENTATION(#9,'Body','SweptSolid',(#59));
#66=IFCPRODUCTDEFINITIONSHAPE($,$,(#65));
#67=IFCWALL('3dnJvlPNPEL92DaxudYltg',$,'Wall 1',$,$,#64,#66,$,$);
#68=IFCCARTESIANPOINT((1500.,0.));
#69=IFCDIRECTION((1.,0.));
#70=IFCAXIS2PLACEMENT2D(#68,#69);
#71=IFCRECTANGLEPROFILEDEF(.AREA.,'W2',#70,3000.,200.);
#72=IFCCARTESIANPOINT((0.,0.,0.));
#73=IFCDIRECTION((0.,0.,1.));
#74=IFCDIRECTION((1.,0.,0.));
#75=IFCAXIS2PLACEMENT3D(#72,#73,#74);
#76=IFCDIRECTION((0.,0.,1.));
#77=IFCEXTRUDEDAREASOLID(#71,#75,#76,2400.);
#78=IFCCARTESIANPOINT((4000.,0.,0.));
#79=IFCDIRECTION((0.,0.,1.));
#80=IFCDIRECTION((0.,1.,0.));
#81=IFCAXIS2PLACEMENT3D(#78,#79,#80);
#82=IFCLOCALPLACEMENT(#27,#81);
#83=IFCSHAPEREPRESENTATION(#9,'Body','SweptSolid',(#77));
#84=IFCPRODUCTDEFINITIONSHAPE($,$,(#83));
#85=IFCWALL('32HAqt9Gn5Nf0KjVZjQNgZ',$,'Wall 2',$,$,#82,#84,$,$);
#86=IFCCARTESIANPOINT((0.,0.));
#87=IFCCARTESIANPOINT((4000.,0.));
#88=IFCCARTESIANPOINT((4000.,3000.));
#89=IFCCARTESIANPOINT((0.,3000.));
#90=IFCCARTESIANPOINT((0.,0.));
#91=IFCPOLYLINE((#86,#87,#88,#89,#90));
#92=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,'Slab',#91);
#93=IFCCARTESIANPOINT((0.,0.,0.));
#94=IFCDIRECTION((0.,0.,1.));
#95=IFCDIRECTION((1.,0.,0.));
#96=IFCAXIS2PLACEMENT3D(#93,#94,#95);
#97=IFCDIRECTION((0.,0.,1.));
#98=IFCEXTRUDEDAREASOLID(#92,#96,#97,200.);
#99=IFCCARTESIANPOINT((0.,0.,-200.));
#100=IFCDIRECTION((0.,0.,1.));
#101=IFCDIRECTION((1.,0.,0.));
#102=IFCAXIS2PLACEMENT3D(#99,#100,#101);
#103=IFCLOCALPLACEMENT(#27,#102);
#104=IFCSHAPEREPRESENTATION(#9,'Body','SweptSolid',(#98));
#105=IFCPRODUCTDEFINITIONSHAPE($,$,(#104));
#106=IFCSLAB('1FElPgYwfA0xj6mzL67jye',$,'Floor',$,$,#103,#105,$,$);
#107=IFCCARTESIANPOINT((0.,0.));
#108=IFCDIRECTION((1.,0.));
#109=IFCAXIS2PLACEMENT2D(#107,#108);
#110=IFCCIRCLEPROFILEDEF(.AREA.,'Col',#109,150.);
#111=IFCCARTESIANPOINT((0.,0.,0.));
#112=IFCDIRECTION((0.,0.,1.));
#113=IFCDIRECTION((1.,0.,0.));
#114=IFCAXIS2PLACEMENT3D(#111,#112,#113);
#115=IFCDIRECTION((0.,0.,1.));
#116=IFCEXTRUDEDAREASOLID(#110,#114,#115,2400.);
#117=IFCCARTESIANPOINT((2000.,1500.,0.));
#118=IFCDIRECTION((0.,0.,1.));
#119=IFCDIRECTION((1.,0.,0.));
#120=IFCAXIS2PLACEMENT3D(#117,#118,#119);
#121=IFCLOCALPLACEMENT(#27,#120);
#122=IFCSHAPEREPRESENTATION(#9,'Body','SweptSolid',(#116));
#123=IFCPRODUCTDEFINITIONSHAPE($,$,(#122));
#124=IFCCOLUMN('2C5ktDmaT8RvJyjZvG4iHx',$,'Column',$,$,#121,#123,$,$);
#125=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);
#126=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('60min'),$);
#127=IFCPROPERTYSET('1GMgi4u1fF0BiHSBJhwQc3',$,'Pset_WallCommon',$,(#125,#126));
#128=IFCRELDEFINESBYPROPERTIES('25u7w0dzj9TQnxbIvXzc0m',$,$,$,(#49),#127);
#129=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);
#130=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('60min'),$);
#131=IFCPROPERTYSET('0U027CQKvEBAFYHHWG4rxX',$,'Pset_WallCommon',$,(#129,#130));
#132=IFCRELDEFINESBYPROPERTIES('393MWnN_vBGhLc3TbRotqB',$,$,$,(#67),#131);
#133=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);
#134=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('60min'),$);
#135=IFCPROPERTYSET('2qKesr9qL8HQx2jOxxnZUk',$,'Pset_WallCommon',$,(#133,#134));
#136=IFCRELDEFINESBYPROPERTIES('2yALL68dfBYPCcv3ogAFgE',$,$,$,(#85),#135);
#137=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);
#138=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('60min'),$);
#139=IFCPROPERTYSET('2$QjNU$m573vLlJy_a3ADb',$,'Pset_WallCommon',$,(#137,#138));
#140=IFCRELDEFINESBYPROPERTIES('3u6TI4wpnDRB6XvQ13Yf_6',$,$,$,(#106),#139);
#141=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);
#142=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('60min'),$);
#143=IFCPROPERTYSET('14RPm1uuXF2eEHCJeav2_V',$,'Pset_WallCommon',$,(#141,#142));
#144=IFCRELDEFINESBYPROPERTIES('3LGhB1kX112AQnU9W8yAmm',$,$,$,(#124),#143);
#145=IFCRELCONTAINEDINSPATIALSTRUCTURE('1RpOZZWwbDA9eqZskFoWhK',$,$,$,(#49,#67,#85,#106,#124),#28);
ENDSEC;
END-ISO-10303-21;
`;

/**
 * An annotation carrying bare 2D curves and no solid at all.
 *
 * ⚠ The case that proves the reader is not only a profile reader: an
 * `IfcShapeRepresentation` of type `Curve2D` whose items are an `IfcPolyline`
 * and an `IfcCircle` directly, with nothing swept. A reader built only around
 * `IfcExtrudedAreaSolid` imports nothing from this and reports no loss, which
 * is the silent-success shape.
 */
export const IFC_CURVES = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('','2026-09-19T10:56:39',(''),(''),'IfcOpenShell 0.8.0','IfcOpenShell 0.8.0','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#2=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#3=IFCUNITASSIGNMENT((#1,#2));
#4=IFCCARTESIANPOINT((0.,0.,0.));
#5=IFCDIRECTION((0.,0.,1.));
#6=IFCDIRECTION((1.,0.,0.));
#7=IFCAXIS2PLACEMENT3D(#4,#5,#6);
#8=IFCDIRECTION((0.,1.));
#9=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#7,#8);
#10=IFCPROJECT('1MGfOGbuvAZuFOH6livXbk',$,'Draft IFC fixture',$,$,$,$,(#9),#3);
#11=IFCCARTESIANPOINT((0.,0.,0.));
#12=IFCDIRECTION((0.,0.,1.));
#13=IFCDIRECTION((1.,0.,0.));
#14=IFCAXIS2PLACEMENT3D(#11,#12,#13);
#15=IFCLOCALPLACEMENT($,#14);
#16=IFCSITE('0R11362gf4whPLy5GhJ2fl',$,'Site',$,$,#15,$,$,.ELEMENT.,$,$,$,$,$);
#17=IFCCARTESIANPOINT((1000.,0.,0.));
#18=IFCDIRECTION((0.,0.,1.));
#19=IFCDIRECTION((1.,0.,0.));
#20=IFCAXIS2PLACEMENT3D(#17,#18,#19);
#21=IFCLOCALPLACEMENT(#15,#20);
#22=IFCBUILDING('0N$18rbZnFiBwc1pdk6wI8',$,'Building',$,$,#21,$,$,.ELEMENT.,$,$,$);
#23=IFCCARTESIANPOINT((0.,500.,0.));
#24=IFCDIRECTION((0.,0.,1.));
#25=IFCDIRECTION((1.,0.,0.));
#26=IFCAXIS2PLACEMENT3D(#23,#24,#25);
#27=IFCLOCALPLACEMENT(#21,#26);
#28=IFCBUILDINGSTOREY('0MM5fPbq58zRLfd3vXPQnp',$,'Level 0',$,$,#27,$,$,.ELEMENT.,$);
#29=IFCRELAGGREGATES('34DTlURc17MfNy50IHhAzX',$,$,$,#10,(#16));
#30=IFCRELAGGREGATES('0no50Pz5r2chOgQ$8iia0S',$,$,$,#16,(#22));
#31=IFCRELAGGREGATES('1CEjmDZZ18WR_vifFGvtll',$,$,$,#22,(#28));
#32=IFCCARTESIANPOINT((0.,0.));
#33=IFCCARTESIANPOINT((1000.,0.));
#34=IFCCARTESIANPOINT((1000.,800.));
#35=IFCPOLYLINE((#32,#33,#34));
#36=IFCCARTESIANPOINT((500.,400.));
#37=IFCDIRECTION((1.,0.));
#38=IFCAXIS2PLACEMENT2D(#36,#37);
#39=IFCCIRCLE(#38,250.);
#40=IFCSHAPEREPRESENTATION(#9,'Annotation','Curve2D',(#35,#39));
#41=IFCPRODUCTDEFINITIONSHAPE($,$,(#40));
#42=IFCCARTESIANPOINT((0.,0.,0.));
#43=IFCDIRECTION((0.,0.,1.));
#44=IFCDIRECTION((1.,0.,0.));
#45=IFCAXIS2PLACEMENT3D(#42,#43,#44);
#46=IFCLOCALPLACEMENT(#27,#45);
#47=IFCANNOTATION('3h86nRejr2au3iKKfAMMgm',$,'Notes',$,$,#46,#41);
#48=IFCRELCONTAINEDINSPATIALSTRUCTURE('0l4Rl9079DQesLdQ35BZ6D',$,$,$,(#47),#28);
ENDSEC;
END-ISO-10303-21;
`;

/**
 * A product whose only representation is a tessellated mesh.
 *
 * ⛔⛔ **THE FILE IS PERFECTLY VALID AND THIS READER CAN DRAW NONE OF IT**, and
 * that is the outcome most real IFC models produce — a body written as
 * triangles has no profile to take a plan from. The report must say the file
 * was read, name `IFCTRIANGULATEDFACESET` as the thing it could not draw, and
 * NOT refuse: a refusal would blame the file for Draft's limit.
 */
export const IFC_MESHONLY = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('','2026-09-19T10:56:40',(''),(''),'IfcOpenShell 0.8.0','IfcOpenShell 0.8.0','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#2=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#3=IFCUNITASSIGNMENT((#1,#2));
#4=IFCCARTESIANPOINT((0.,0.,0.));
#5=IFCDIRECTION((0.,0.,1.));
#6=IFCDIRECTION((1.,0.,0.));
#7=IFCAXIS2PLACEMENT3D(#4,#5,#6);
#8=IFCDIRECTION((0.,1.));
#9=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#7,#8);
#10=IFCPROJECT('1Gl5T7bUX9e9AyoaEt_aZs',$,'Draft IFC fixture',$,$,$,$,(#9),#3);
#11=IFCCARTESIANPOINT((0.,0.,0.));
#12=IFCDIRECTION((0.,0.,1.));
#13=IFCDIRECTION((1.,0.,0.));
#14=IFCAXIS2PLACEMENT3D(#11,#12,#13);
#15=IFCLOCALPLACEMENT($,#14);
#16=IFCSITE('1kUctsKRbBmO_vQgmmeMec',$,'Site',$,$,#15,$,$,.ELEMENT.,$,$,$,$,$);
#17=IFCCARTESIANPOINT((1000.,0.,0.));
#18=IFCDIRECTION((0.,0.,1.));
#19=IFCDIRECTION((1.,0.,0.));
#20=IFCAXIS2PLACEMENT3D(#17,#18,#19);
#21=IFCLOCALPLACEMENT(#15,#20);
#22=IFCBUILDING('1uSYlnNL9BBhxxmczhOKhO',$,'Building',$,$,#21,$,$,.ELEMENT.,$,$,$);
#23=IFCCARTESIANPOINT((0.,500.,0.));
#24=IFCDIRECTION((0.,0.,1.));
#25=IFCDIRECTION((1.,0.,0.));
#26=IFCAXIS2PLACEMENT3D(#23,#24,#25);
#27=IFCLOCALPLACEMENT(#21,#26);
#28=IFCBUILDINGSTOREY('2zTVSLYwP3pvkNQP93U8G5',$,'Level 0',$,$,#27,$,$,.ELEMENT.,$);
#29=IFCRELAGGREGATES('2Vxmd_UwnBQOdGXqpa2PJr',$,$,$,#10,(#16));
#30=IFCRELAGGREGATES('1TC0Q36uH72BRtrNsQ8nr$',$,$,$,#16,(#22));
#31=IFCRELAGGREGATES('1oL2xc_n1AruCpghMQxQZW',$,$,$,#22,(#28));
#32=IFCCARTESIANPOINTLIST3D(((0.,0.,0.),(1000.,0.,0.),(1000.,1000.,0.),(0.,1000.,0.),(0.,0.,500.),(1000.,0.,500.),(1000.,1000.,500.),(0.,1000.,500.)));
#33=IFCTRIANGULATEDFACESET(#32,$,.T.,((1,2,3),(1,3,4),(5,6,7),(5,7,8),(1,2,6),(1,6,5),(3,4,8),(3,8,7)),$);
#34=IFCSHAPEREPRESENTATION(#9,'Body','Tessellation',(#33));
#35=IFCPRODUCTDEFINITIONSHAPE($,$,(#34));
#36=IFCCARTESIANPOINT((0.,0.,0.));
#37=IFCDIRECTION((0.,0.,1.));
#38=IFCDIRECTION((1.,0.,0.));
#39=IFCAXIS2PLACEMENT3D(#36,#37,#38);
#40=IFCLOCALPLACEMENT(#27,#39);
#41=IFCPROXY('0To_n1HxX6gx584EDlkQfH',$,'Blob',$,$,#40,#35,.PRODUCT.,$);
#42=IFCRELCONTAINEDINSPATIALSTRUCTURE('2VulwsiDD7ZA5msCKw$vmo',$,$,$,(#41),#28);
ENDSEC;
END-ISO-10303-21;
`;

/**
 * The same shape declared in FEET, through an `IfcConversionBasedUnit`.
 *
 * ⚠⚠ **This is STEP's inch defect from a new direction.** A reader that
 * handles only `IfcSIUnit` sees no length unit here and leaves the numbers
 * alone — so a deck 10 feet across arrives 10 units across in a millimetre
 * drawing, 304.8× too small, with nothing on screen to say so. The conversion
 * factor lives two references deep, in an `IfcMeasureWithUnit` pointing at an
 * `IfcSIUnit`, which is why it is easy to miss.
 */
export const IFC_FEET = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('','2026-09-19T10:56:40',(''),(''),'IfcOpenShell 0.8.0','IfcOpenShell 0.8.0','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#2=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#3=IFCUNITASSIGNMENT((#35,#2));
#4=IFCCARTESIANPOINT((0.,0.,0.));
#5=IFCDIRECTION((0.,0.,1.));
#6=IFCDIRECTION((1.,0.,0.));
#7=IFCAXIS2PLACEMENT3D(#4,#5,#6);
#8=IFCDIRECTION((0.,1.));
#9=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#7,#8);
#10=IFCPROJECT('1099iKrk16_v4EZ$Urj1Hx',$,'Draft IFC fixture',$,$,$,$,(#9),#3);
#11=IFCCARTESIANPOINT((0.,0.,0.));
#12=IFCDIRECTION((0.,0.,1.));
#13=IFCDIRECTION((1.,0.,0.));
#14=IFCAXIS2PLACEMENT3D(#11,#12,#13);
#15=IFCLOCALPLACEMENT($,#14);
#16=IFCSITE('3VMabTCGvF_fGML_haePOX',$,'Site',$,$,#15,$,$,.ELEMENT.,$,$,$,$,$);
#17=IFCCARTESIANPOINT((1000.,0.,0.));
#18=IFCDIRECTION((0.,0.,1.));
#19=IFCDIRECTION((1.,0.,0.));
#20=IFCAXIS2PLACEMENT3D(#17,#18,#19);
#21=IFCLOCALPLACEMENT(#15,#20);
#22=IFCBUILDING('2_sDdTGB50hvOLpJ2wvwIx',$,'Building',$,$,#21,$,$,.ELEMENT.,$,$,$);
#23=IFCCARTESIANPOINT((0.,500.,0.));
#24=IFCDIRECTION((0.,0.,1.));
#25=IFCDIRECTION((1.,0.,0.));
#26=IFCAXIS2PLACEMENT3D(#23,#24,#25);
#27=IFCLOCALPLACEMENT(#21,#26);
#28=IFCBUILDINGSTOREY('35SXvAVdD6C9yr0jnOOoID',$,'Level 0',$,$,#27,$,$,.ELEMENT.,$);
#29=IFCRELAGGREGATES('10kFycTlrB0vHc_$czMLl1',$,$,$,#10,(#16));
#30=IFCRELAGGREGATES('3YwawtfPX3qvR7vsRHp9MN',$,$,$,#16,(#22));
#31=IFCRELAGGREGATES('2tuLHsyFf07QhvU6FVbwb4',$,$,$,#22,(#28));
#32=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#33=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),#32);
#34=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);
#35=IFCCONVERSIONBASEDUNIT(#34,.LENGTHUNIT.,'FOOT',#33);
#36=IFCCARTESIANPOINT((0.,0.));
#37=IFCCARTESIANPOINT((10.,0.));
#38=IFCCARTESIANPOINT((10.,8.));
#39=IFCCARTESIANPOINT((0.,0.));
#40=IFCPOLYLINE((#36,#37,#38,#39));
#41=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,'P',#40);
#42=IFCCARTESIANPOINT((0.,0.,0.));
#43=IFCDIRECTION((0.,0.,1.));
#44=IFCDIRECTION((1.,0.,0.));
#45=IFCAXIS2PLACEMENT3D(#42,#43,#44);
#46=IFCDIRECTION((0.,0.,1.));
#47=IFCEXTRUDEDAREASOLID(#41,#45,#46,8.);
#48=IFCCARTESIANPOINT((0.,0.,0.));
#49=IFCDIRECTION((0.,0.,1.));
#50=IFCDIRECTION((1.,0.,0.));
#51=IFCAXIS2PLACEMENT3D(#48,#49,#50);
#52=IFCLOCALPLACEMENT(#27,#51);
#53=IFCSHAPEREPRESENTATION(#9,'Body','SweptSolid',(#47));
#54=IFCPRODUCTDEFINITIONSHAPE($,$,(#53));
#55=IFCSLAB('0sBvhw5L92uAdwMzN4hOJU',$,'Deck',$,$,#52,#54,$,$);
#56=IFCRELCONTAINEDINSPATIALSTRUCTURE('1GLhW235P7pPTOo5v2PwsU',$,$,$,(#55),#28);
ENDSEC;
END-ISO-10303-21;
`;
