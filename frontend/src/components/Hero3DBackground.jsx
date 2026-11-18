import React, { useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Float, Edges } from "@react-three/drei";

/**
 * Formas geométricas 3D animadas con paleta BlockMaker (azul/índigo y violeta/morado)
 */
function AnimatedShapes() {
  const mainGroupRef = useRef();
  const icoRef = useRef();
  const torusRef = useRef();
  const octaRef = useRef();

  useFrame((_, delta) => {
    if (mainGroupRef.current) {
      mainGroupRef.current.rotation.y += delta * 0.08;
    }
    if (icoRef.current) {
      icoRef.current.rotation.x += delta * 0.18;
      icoRef.current.rotation.y += delta * 0.24;
    }
    if (torusRef.current) {
      torusRef.current.rotation.z -= delta * 0.15;
      torusRef.current.rotation.x += delta * 0.1;
    }
    if (octaRef.current) {
      octaRef.current.rotation.y -= delta * 0.25;
      octaRef.current.rotation.z += delta * 0.18;
    }
  });

  return (
    <group ref={mainGroupRef} position={[2.2, 0, 0]}>
      {/* 1. Icosaedro Principal con bordes iluminados índigo/violeta */}
      <Float speed={1.6} rotationIntensity={0.5} floatIntensity={0.8}>
        <mesh ref={icoRef} position={[0.4, 0.1, 0]}>
          <icosahedronGeometry args={[1.65, 0]} />
          <meshStandardMaterial
            color="#0f172a"
            transparent
            opacity={0.65}
            roughness={0.2}
            metalness={0.85}
          />
          <Edges scale={1.005} threshold={15} color="#6366f1" />
        </mesh>
      </Float>

      {/* 2. Toroide Orbital en wireframe morado */}
      <Float speed={1.2} rotationIntensity={0.4} floatIntensity={0.5}>
        <mesh ref={torusRef} position={[0.4, 0.1, -0.3]}>
          <torusGeometry args={[2.5, 0.035, 16, 72]} />
          <meshBasicMaterial color="#a855f7" wireframe transparent opacity={0.45} />
        </mesh>
      </Float>

      {/* 3. Octaedro Satélite con bordes cian/azul */}
      <Float speed={2.2} rotationIntensity={0.8} floatIntensity={1.1}>
        <mesh ref={octaRef} position={[-2.2, 0.85, -1.2]}>
          <octahedronGeometry args={[0.7, 0]} />
          <meshStandardMaterial
            color="#1e1b4b"
            transparent
            opacity={0.55}
            roughness={0.3}
            metalness={0.8}
          />
          <Edges scale={1.01} threshold={15} color="#38bdf8" />
        </mesh>
      </Float>
    </group>
  );
}

/**
 * Componente: Hero3DBackground
 * Fondo 3D sutil y decorativo posicionado detrás del contenido del Hero.
 */
export function Hero3DBackground() {
  return (
    <div className="absolute inset-0 z-0 opacity-40 pointer-events-none">
      <Canvas
        camera={{ position: [0, 0, 5.5], fov: 45 }}
        dpr={[1, 1.5]}
        gl={{ antialias: true, alpha: true }}
      >
        <ambientLight intensity={0.6} />
        <directionalLight position={[5, 5, 5]} intensity={1.2} color="#818cf8" />
        <pointLight position={[-4, -3, 2]} intensity={1} color="#c084fc" />
        <AnimatedShapes />
      </Canvas>
    </div>
  );
}

export default Hero3DBackground;
